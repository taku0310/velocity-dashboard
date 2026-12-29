import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createGitHub } from '../server/github';
import { createReporter } from '../server/reporter';
import { readToken } from '../server/token';
import { buildReport, parseRepos } from '../server/report';
import { sortPlans, type PlanReport } from '../shared/report';
import { fakeGitHub, sha, type FakeRepo, type Files } from './fakeGitHub';

const PLAN = 'docs/superpowers/plans/2026-01-01-stop.md';
const SPEC = 'docs/superpowers/specs/2026-01-01-stop-design.md';
const RECORD = 'docs/superpowers/drift/2026-01-01-stop.json';
const plan = `# 停止\n**Spec:** \`${SPEC}\`\n### Task 1: a\n- [x] a\n- [ ] b\n`;
const drift = (id: string, over = {}) => ({
  id, between: 'plan-impl', title: `差分 ${id}`, suggestion: '直す',
  evidence: [{ side: 'plan', path: PLAN, line: 3, quote: 'Task 1' }, { side: 'impl', path: 'src/a b.ts', line: 7, quote: 'x' }],
  ...over,
});
const record = (commit: string, over = {}) => JSON.stringify({
  version: 1, spec: SPEC, plan: PLAN, checkedAt: '2026-01-02T00:00:00Z', commit: sha(commit), files: ['src/a b.ts'], drifts: [], unchecked: [], ...over,
});
const base: Files = { [PLAN]: plan, [SPEC]: 'spec', 'src/a b.ts': '1' };
const repoOf = (rec: string | null, now: Files = {}, extra: Partial<FakeRepo> = {}): FakeRepo => ({
  commits: { checked: base, now: { ...base, ...now, ...(rec === null ? {} : { [RECORD]: rec }) }, ...extra.commits },
  head: 'now',
  pulls: extra.pulls,
});
const report = async (repos: Record<string, FakeRepo>, names = Object.keys(repos)) =>
  buildReport(names, createGitHub({ fetch: fakeGitHub(repos).fetch }));
const only = async (repo: FakeRepo) => (await report({ 'o/r': repo })).plans[0];

describe('プランの状態', () => {
  it('記録がなければ未確認で、チェックの数を出す', async () => {
    expect(await only(repoOf(null))).toMatchObject({ status: 'unchecked', title: '停止', done: 1, total: 2, recordErrors: [] });
  });
  it('記録が新しく、差分がなければ差分なし', async () => {
    expect(await only(repoOf(record('checked')))).toMatchObject({ status: 'clean', staleReasons: [], checkedAt: '2026-01-02T00:00:00Z' });
  });
  it('意図した差分は、開いている差分に数えない', async () => {
    const accepted = drift('D1', { accepted: { reason: 'わざと', date: '2026-01-02' } });
    expect(await only(repoOf(record('checked', { drifts: [accepted] })))).toMatchObject({ status: 'clean', open: [], accepted: [{ id: 'D1' }] });
    expect(await only(repoOf(record('checked', { drifts: [accepted, drift('D2')] })))).toMatchObject({ status: 'drift', open: [{ id: 'D2' }] });
  });
  it.each([
    ['設計書', { [SPEC]: 'spec2' }, SPEC],
    ['プラン', { [PLAN]: `${plan}\n` }, PLAN],
    ['実装', { 'src/a b.ts': '2' }, 'src/a b.ts'],
  ])('%sが変わると、確認が古い', async (_n, now, path) => {
    const result = await only(repoOf(record('checked'), now as unknown as Files));
    expect(result.status).toBe('stale');
    expect(result.staleReasons.join()).toContain(path);
  });
  it('対象のフォルダにファイルが増えても、対象のファイルが消えても、確認が古い', async () => {
    expect((await only(repoOf(record('checked', { files: ['src'] }), { 'src/new.ts': '1' }))).status).toBe('stale');
    const gone = repoOf(record('checked'));
    delete gone.commits.now['src/a b.ts'];
    expect((await only(gone)).status).toBe('stale');
  });
  it('対象でないファイルが変わっても、古くならない', async () => {
    expect((await only(repoOf(record('checked'), { 'README.md': '2' }))).status).toBe('clean');
  });
  it('確認した版が GitHub になければ、差分なしにしない', async () => {
    const result = await only(repoOf(record('どこにもない')));
    expect(result.status).toBe('stale');
    expect(result.staleReasons.join()).toContain('GitHub');
  });
  it('差分があって古いときは、差分ありのまま、古い理由も出す', async () => {
    const result = await only(repoOf(record('checked', { drifts: [drift('D1')] }), { [SPEC]: 'spec2' }));
    expect(result.status).toBe('drift');
    expect(result.staleReasons).toHaveLength(1);
  });
  it('形の合わない記録と、別のプランの記録は、理由を出して未確認にする', async () => {
    for (const text of ['{', '{}', record('checked', { plan: 'docs/superpowers/plans/other.md' })]) {
      const result = await only(repoOf(text));
      expect(result.status).toBe('unchecked');
      expect(result.recordErrors.length).toBeGreaterThan(0);
    }
  });
});

describe('根拠のリンク', () => {
  it('確認した版の、その行を開く', async () => {
    const { open } = await only(repoOf(record('checked', { drifts: [drift('D1')] })));
    expect(open[0].evidence.map((e) => e.url)).toEqual([
      `https://github.com/o/r/blob/${sha('checked')}/${PLAN}?plain=1#L3`,
      `https://github.com/o/r/blob/${sha('checked')}/src/a%20b.ts#L7`,
    ]);
  });
  it('サブモジュールの中は、部品のリポジトリを開く', async () => {
    const pin = sha('part');
    const inside = drift('D1', { evidence: [drift('D1').evidence[0], { side: 'impl', path: 'parts/x/a.c', line: 2, quote: 'x' }] });
    const repo = repoOf(record('checked', { drifts: [inside] }));
    Object.assign(repo.commits.checked, {});
    repo.commits.checked = { ...base, 'parts/x': { submodule: pin }, '.gitmodules': '[submodule "parts/x"]\n\tpath = parts/x\n\turl = https://github.com/o/part.git\n' };
    expect((await only(repo)).open[0].evidence[1].url).toBe(`https://github.com/o/part/blob/${pin}/a.c#L2`);
  });
});

describe('PR のブランチ', () => {
  const pull = (files: Files, changed: string[], extra = {}) => ({
    commits: { pr: { ...base, [RECORD]: record('checked'), ...files } }, pulls: [{ number: 3, head: 'pr', changed, ...extra }],
  });
  it('プランを変えた PR があれば、そちらを出す', async () => {
    const result = await only(repoOf(null, {}, pull({ [PLAN]: plan.replace('- [ ]', '- [x]') }, [PLAN])));
    expect(result).toMatchObject({ done: 2, ref: { sha: sha('pr'), pr: { number: 3, branch: 'branch-3' } } });
  });
  it('対象の実装だけを変えた PR でも、確認が古いと出す', async () => {
    const result = await only(repoOf(record('checked'), {}, pull({ 'src/a b.ts': '2' }, ['src/a b.ts'])));
    expect(result).toMatchObject({ status: 'stale', ref: { pr: { number: 3 } } });
  });
  it('昔の版を持つだけの PR とフォークからの PR は、既定のブランチを上書きしない', async () => {
    const now = { [PLAN]: plan.replace('- [ ]', '- [x]') };
    for (const extra of [pull({}, ['README.md']), pull({}, [PLAN], { fork: true })]) {
      const result = await only(repoOf(null, now, extra));
      expect(result.done).toBe(2);
      expect(result.ref.pr).toBeUndefined();
    }
  });
  it('PR にだけあるプランも出す', async () => {
    const other = 'docs/superpowers/plans/2026-02-01-new.md';
    const { plans } = await report({ 'o/r': repoOf(null, {}, pull({ [other]: '# 新しい' }, [other])) });
    expect(plans.map((p) => p.title)).toEqual(['新しい', '停止']);
  });
});

describe('読み取り', () => {
  it('読めないリポジトリがあっても、ほかは出す', async () => {
    const result = await report({ 'o/r': repoOf(null) }, ['o/none', 'o/r']);
    expect(result.plans).toHaveLength(1);
    expect(result.failures).toEqual([{ repo: 'o/none', reason: expect.stringContaining('見つからない') }]);
  });
  it('プランのないリポジトリを知らせる', async () => {
    expect((await report({ 'o/r': { commits: { now: { a: '1' } }, head: 'now' } })).empty).toEqual(['o/r']);
  });
  it.each([
    [403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1767312000' }, 'GITHUB_TOKEN'],
    [401, {}, 'GITHUB_TOKEN'],
    [500, {}, '500'],
  ])('%s のときの理由を出す', async (status, headers, word) => {
    const github = createGitHub({ fetch: async () => new Response('{}', { status, headers: headers as Record<string, string> }) });
    expect((await buildReport(['o/r'], github)).failures[0].reason).toContain(word);
  });
  it('つながらないときの理由を出す', async () => {
    const github = createGitHub({ fetch: async () => { throw new TypeError('fetch failed'); } });
    expect((await buildReport(['o/r'], github)).failures[0].reason).toContain('接続');
  });
  it('トークンを GitHub に付け、結果には出さない', async () => {
    const { fetch, calls } = fakeGitHub({ 'o/r': repoOf(null) });
    const result = await buildReport(['o/r'], createGitHub({ token: 'secret-token', fetch }));
    expect(calls.every((c) => c.auth === 'Bearer secret-token')).toBe(true);
    expect(JSON.stringify(result)).not.toContain('secret-token');
  });
  it('5分は覚えた結果を返し、再取得では読み直し、失敗は覚えない', async () => {
    const good = fakeGitHub({ 'o/r': repoOf(null) });
    let now = 0;
    let names = ['o/r'];
    const get = createReporter({ repos: () => names, github: createGitHub({ fetch: good.fetch }), now: () => now });
    await get(false);
    const first = good.calls.length;
    now = 299_000;
    await get(false);
    expect(good.calls.length).toBe(first);
    await get(true);
    const second = good.calls.length;
    expect(second).toBeGreaterThan(first);
    now += 301_000;
    await get(false);
    expect(good.calls.length).toBeGreaterThan(second);
    names = ['o/none'];
    await get(true);
    names = ['o/r'];
    expect((await get(false)).plans).toHaveLength(1);
  });
});

it('repos.json の誤りを断る', () => {
  expect(parseRepos('["a/b", "c/d.e"]')).toEqual(['a/b', 'c/d.e']);
  for (const bad of ['{', '{}', '["a"]', '["a/b/../c"]', '["../b"]']) expect(() => parseRepos(bad)).toThrow('repos.json');
});

it('差分あり、確認が古い、未確認、差分なしの順に並べ、同じ組は新しいプランから出す', () => {
  const p = (status: string, date: string) => ({ status, path: `docs/superpowers/plans/${date}-x.md`, repo: 'o/r' }) as PlanReport;
  const sorted = sortPlans([p('clean', '2026-09-01'), p('unchecked', '2026-01-01'), p('drift', '2026-01-01'), p('stale', '2026-01-01'), p('drift', '2026-02-01')]);
  expect(sorted.map((x) => x.status + x.path.slice(28, 30))).toEqual(['drift02', 'drift01', 'stale01', 'unchecked01', 'clean09']);
});

it('トークンは .env からだけ読み、シェルの GITHUB_TOKEN は使わない', () => {
  const dir = mkdtempSync(join(tmpdir(), 'token-'));
  vi.stubEnv('GITHUB_TOKEN', 'from-shell');
  try {
    expect(readToken(join(dir, '.env'))).toBe('');
    writeFileSync(join(dir, '.env'), '# 読み取りだけ\nGITHUB_TOKEN="from-file"\n');
    expect(readToken(join(dir, '.env'))).toBe('from-file');
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true });
  }
});
