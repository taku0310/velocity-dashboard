#!/usr/bin/env node
// 設計書・プラン・実装の食い違いの「候補」を集めて JSON で出す。本物の差分かどうかは判断しない。
//   node collect.mjs <対象のリポジトリ> <プランのパス> [--until <コミット>]
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parsePlan } from './plan.mjs';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { until: { type: 'string' } } });
const [repo, planPath] = positionals;
if (!repo || !planPath) {
  console.error('使い方: node collect.mjs <対象のリポジトリ> <プランのパス> [--until <コミット>]');
  process.exit(2);
}

const run = (dir, ...args) =>
  execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe', maxBuffer: 1 << 28 });
const git = (...args) => run(repo, ...args);
const lines = (text) => text.split('\n').filter(Boolean);
const notes = [];

const commit = git('rev-parse', 'HEAD').trim();
const until = values.until ? git('rev-parse', '--verify', `${values.until}^{commit}`).trim() : commit;
const show = (path) => git('show', `${until}:${path}`);
const plan = show(planPath);

// --- プラン ---

const { tasks, files: planned, spec: specPath } = parsePlan(plan);

function matcher(path) {
  const escaped = path.replace(/[.+^$()|[\]\\{}?]/g, '\\$&')
    .replace(/\*\*\/?|\*/g, (star) => (star === '*' ? '[^/]*' : '.*'));
  // 別のリポジトリ（サブモジュール）の中のパスや、ファイル名だけの書き方にも合わせる。
  return new RegExp(`(^|/)${escaped}${path.endsWith('/') ? '.*' : ''}$`);
}

// --- 実装 ---

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const added = lines(git('log', '--diff-filter=A', '--format=%H', until, '--', planPath))[0];
if (!added) throw new Error(`${planPath} を追加したコミットが見つかりません（履歴が浅いクローンかもしれません）`);
// プランと実装が1つのコミットにまとめられていることがあるので、追加の1つ前から比べる。
const parents = git('show', '-s', '--format=%P', added).trim();
const base = parents ? parents.split(' ')[0] : EMPTY_TREE;

const changed = [];
for (const row of lines(git('diff', '--raw', '--no-abbrev', '--no-renames', base, until))) {
  const [meta, path] = row.split('\t');
  const [oldMode, newMode, oldSha, newSha] = meta.slice(1).split(' ');
  if (oldMode === '160000' && newMode === '160000') {
    try {
      changed.push(...lines(run(join(repo, path), 'diff', '--name-only', '--no-renames', oldSha, newSha)).map((f) => `${path}/${f}`));
    } catch {
      notes.push(`サブモジュール ${path} の ${oldSha.slice(0, 7)} から ${newSha.slice(0, 7)} までの変更を読めませんでした`);
      changed.push(path);
    }
  } else {
    changed.push(path);
  }
}
const implementation = changed.filter((f) => !f.startsWith('docs/superpowers/'));
const patterns = planned.map((p) => ({ ...p, re: matcher(p.path) }));

// --- 設計書 ---

let spec = specPath;
let specText = '';
if (!spec) {
  notes.push('プランに、対応する設計書（**Spec:** の行）がありません');
} else {
  try {
    specText = show(spec);
  } catch {
    notes.push(`プランが指す設計書 ${spec} がありません`);
    spec = null;
  }
}
const idsIn = (text) => new Set(text.match(/\b(?:FR|NFR|AT|REQ|UC|AC)-\d+\b/g) ?? []);
const planIds = idsIn(plan);
// 「設計書 5.3、7」のような節の番号での参照
const planRefs = new Set([...plan.matchAll(/(?:設計書|spec|§)([\s\d.、,と章節]+)/gi)].flatMap((m) => m[1].match(/\d+(?:\.\d+)*/g) ?? []));
const missingSections = [];
let specFence = false;
specText.split('\n').forEach((text, i) => {
  if (/^\s*(```|~~~)/.test(text)) specFence = !specFence;
  const m = specFence ? null : /^#{2,3}\s+(.*)$/.exec(text);
  if (!m) return;
  const [, number, title] = /^(\d+(?:\.\d+)*)?\.?\s*(.*)$/.exec(m[1]);
  if (!(number && planRefs.has(number)) && !plan.includes(title)) missingSections.push({ line: i + 1, title: m[1] });
});

console.log(JSON.stringify({
  repo,
  plan: planPath,
  spec,
  base,
  until,
  commit,
  dirty: git('status', '--porcelain').trim() !== '',
  notes,
  tasks,
  plannedUnchanged: patterns.filter((p) => !changed.some((f) => p.re.test(f))).map(({ path, line }) => ({ path, line })),
  changedUnplanned: implementation.filter((f) => !patterns.some((p) => p.re.test(f))),
  specCommits: spec ? lines(git('log', '--format=%h%x09%as%x09%s', `${added}..${until}`, '--', spec)).map((l) => {
    const [sha, date, subject] = l.split('\t');
    return { sha, date, subject };
  }) : [],
  specDiff: spec ? git('diff', '-U0', added, until, '--', spec) : '',
  missingIds: [...idsIn(specText)].filter((id) => !planIds.has(id)).sort(),
  missingSections,
}, null, 2));
