import { parsePlan } from '../.claude/skills/check-drift/plan.mjs';
import { parseRecord, type Drift, type DriftRecord } from '../shared/drift';
import { sortPlans, type LinkedDrift, type PlanReport, type Report } from '../shared/report';
import { encodePath, GitHubError, type GitHub } from './github';

const PLAN_FILE = /^docs\/superpowers\/plans\/[^/]+\.md$/;
const recordPath = (plan: string) => plan.replace('/plans/', '/drift/').replace(/\.md$/, '.json');

type Entry = { type: string; sha: string };
type Tree = Map<string, Entry>;
type Pull = { number: number; title: string; html_url: string; head: { sha: string; ref: string; repo: { full_name: string } | null }; base: { sha: string } };
interface Ref { sha: string; tree: Tree; pull?: Pull }

export function parseRepos(text: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('repos.json が JSON として読めません');
  }
  const ok = Array.isArray(value) && value.every((r) => typeof r === 'string' && /^[\w-]+\/[\w.-]+$/.test(r));
  if (!ok) throw new Error('repos.json は ["所有者/リポジトリ", …] の形にしてください');
  return [...new Set(value as string[])];
}

const readTree = (github: GitHub, repo: string, commit: string): Promise<Tree> =>
  github.once(`tree ${repo} ${commit}`, async () => {
    const { tree, truncated } = await github.api<{ tree: (Entry & { path: string })[]; truncated: boolean }>(
      `repos/${repo}/git/trees/${commit}?recursive=1`,
    );
    if (truncated) throw new Error('ファイルが多すぎて、全部は読めませんでした');
    return new Map(tree.map(({ path, type, sha }) => [path, { type, sha }]));
  });

const pullFiles = (github: GitHub, repo: string, pull: Pull): Promise<string[]> =>
  github.once(`pull ${repo} ${pull.number} ${pull.base.sha} ${pull.head.sha}`, async () => {
    const files: string[] = [];
    for (let page = 1; page <= 30; page += 1) {
      const part = await github.api<{ filename: string }[]>(`repos/${repo}/pulls/${pull.number}/files?per_page=100&page=${page}`);
      files.push(...part.map((f) => f.filename));
      if (part.length < 100) break;
    }
    return files;
  });

const within = (path: string, target: string) => path === target || path.startsWith(`${target.replace(/\/$/, '')}/`);

// target（ファイルかフォルダ）の中身を表す文字列。中身が同じなら同じになる。
const fingerprint = (tree: Tree, target: string) =>
  [...tree].filter(([path, e]) => e.type !== 'tree' && within(path, target)).map(([path, e]) => `${path} ${e.sha}`).sort().join('\n');

async function readRecord(github: GitHub, repo: string, ref: Ref, plan: string): Promise<{ record?: DriftRecord; errors: string[] }> {
  const path = recordPath(plan);
  if (!ref.tree.has(path)) return { errors: [] };
  const text = await github.file(repo, ref.sha, path);
  let value: unknown;
  try {
    value = JSON.parse(text ?? '');
  } catch {
    return { errors: ['JSON として読めません'] };
  }
  const result = parseRecord(value);
  if ('errors' in result) return result;
  if (result.record.plan !== plan) return { errors: [`別のプラン（${result.record.plan}）の記録です`] };
  return { record: result.record, errors: [] };
}

function targets(plan: string, record?: DriftRecord): string[] {
  return record ? [...new Set([...(record.spec ? [record.spec] : []), plan, ...record.files])] : [plan];
}

// 確認した版のファイル。GitHub にない版なら null
async function checkedTree(github: GitHub, repo: string, commit: string): Promise<Tree | null> {
  try {
    return await readTree(github, repo, commit);
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 404 || e.status === 422)) return null;
    throw e;
  }
}

async function linker(github: GitHub, repo: string, commit: string, tree: Tree | null) {
  const parts = [...(tree ?? [])].filter(([, e]) => e.type === 'commit');
  const modules = parts.length > 0 ? (await github.file(repo, commit, '.gitmodules')) ?? '' : '';
  const urls = new Map(modules.split(/^\[submodule /m).slice(1).map((section) => [
    /^\s*path\s*=\s*(.+?)\s*$/m.exec(section)?.[1] ?? '',
    /^\s*url\s*=\s*(?:https:\/\/github\.com\/|git@github\.com:)([\w-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/m.exec(section)?.[1],
  ]));
  return (path: string, line: number) => {
    const part = parts.find(([p]) => path.startsWith(`${p}/`));
    const partRepo = part && urls.get(part[0]);
    const [r, c, p] = part && partRepo ? [partRepo, part[1].sha, path.slice(part[0].length + 1)] : [repo, commit, path];
    return `https://github.com/${r}/blob/${c}/${encodePath(p)}${/\.md$/i.test(p) ? '?plain=1' : ''}#L${line}`;
  };
}

async function planReport(github: GitHub, repo: string, path: string, ref: Ref): Promise<PlanReport> {
  const [text, { record, errors }] = await Promise.all([github.file(repo, ref.sha, path), readRecord(github, repo, ref, path)]);
  const plan = parsePlan(text ?? '');
  const sum = (key: 'done' | 'total') => plan.tasks.reduce((n, t) => n + t[key], 0);
  const report: PlanReport = {
    repo,
    path,
    url: `https://github.com/${repo}/blob/${ref.sha}/${encodePath(path)}`,
    title: plan.title ?? path.split('/').pop()!,
    ref: {
      sha: ref.sha,
      ...(ref.pull && { pr: { number: ref.pull.number, title: ref.pull.title, url: ref.pull.html_url, branch: ref.pull.head.ref } }),
    },
    done: sum('done'),
    total: sum('total'),
    status: 'unchecked',
    checkedAt: null,
    open: [],
    accepted: [],
    unverified: [],
    staleReasons: [],
    recordErrors: errors,
  };
  if (!record) return report;

  const checked = await checkedTree(github, repo, record.commit);
  const staleReasons = checked
    ? targets(path, record).filter((t) => fingerprint(checked, t) !== fingerprint(ref.tree, t)).map((t) => `${t} が変わりました`)
    : ['確認した版が GitHub にありません'];
  const link = await linker(github, repo, record.commit, checked);
  const linked = (d: Drift): LinkedDrift => ({ ...d, evidence: d.evidence.map((e) => ({ ...e, url: link(e.path, e.line) })) });
  const open = record.drifts.filter((d) => !d.accepted).map(linked);
  return {
    ...report,
    status: open.length > 0 ? 'drift' : staleReasons.length > 0 ? 'stale' : 'clean',
    checkedAt: record.checkedAt,
    open,
    accepted: record.drifts.filter((d) => d.accepted).map(linked),
    unverified: record.unchecked,
    staleReasons,
  };
}

async function repoPlans(github: GitHub, repo: string): Promise<PlanReport[]> {
  const [head, pulls] = await Promise.all([
    github.api<{ sha: string }>(`repos/${repo}/commits/HEAD`),
    github.api<Pull[]>(`repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=100`),
  ]);
  const main: Ref = { sha: head.sha, tree: await readTree(github, repo, head.sha) };
  const branches: Ref[] = await Promise.all(
    pulls.filter((p) => p.head.repo?.full_name === repo)
      .map(async (pull) => ({ sha: pull.head.sha, tree: await readTree(github, repo, pull.head.sha), pull })),
  );
  const paths = new Set([main, ...branches].flatMap((r) => [...r.tree.keys()].filter((p) => PLAN_FILE.test(p))));

  // そのプランに関わるものを変えた PR のうち、最後に動いたものを出す。
  // 昔の版を持っているだけの PR は選ばない。
  const pick = async (path: string): Promise<Ref | null> => {
    for (const ref of branches) {
      if (!ref.tree.has(path)) continue;
      const { record } = await readRecord(github, repo, ref, path);
      const related = [...targets(path, record), recordPath(path)];
      if (related.every((t) => fingerprint(ref.tree, t) === fingerprint(main.tree, t))) continue;
      const changed = await pullFiles(github, repo, ref.pull!);
      if (changed.some((f) => related.some((t) => within(f, t)))) return ref;
    }
    return main.tree.has(path) ? main : null;
  };
  const reports = await Promise.all([...paths].map(async (path) => {
    const ref = await pick(path);
    return ref && planReport(github, repo, path, ref);
  }));
  return reports.filter((r) => r !== null);
}

export async function buildReport(repos: string[], github: GitHub): Promise<Report> {
  const report: Report = { fetchedAt: new Date().toISOString(), plans: [], failures: [], empty: [] };
  await Promise.all(repos.map(async (repo) => {
    try {
      const plans = await repoPlans(github, repo);
      if (plans.length === 0) report.empty.push(repo);
      report.plans.push(...plans);
    } catch (e) {
      report.failures.push({ repo, reason: (e as Error).message });
    }
  }));
  report.plans = sortPlans(report.plans);
  return report;
}
