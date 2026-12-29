// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const SCRIPT = resolve('.claude/skills/check-drift/collect.mjs');
const PLAN = 'docs/superpowers/plans/2026-01-01-stop.md';
const SPEC = 'docs/superpowers/specs/2026-01-01-stop-design.md';
let root: string;

const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'protocol.file.allow=always', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
const write = (dir: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
const commit = (dir: string, files: Record<string, string>, message = 'c') => {
  write(dir, files);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', message);
  return git(dir, 'rev-parse', 'HEAD');
};
const init = (name: string) => {
  const dir = join(root, name);
  mkdirSync(dir);
  git(dir, 'init', '-q');
  return dir;
};
const collect = (dir: string, ...args: string[]) =>
  JSON.parse(execFileSync('node', [SCRIPT, dir, PLAN, ...args], { encoding: 'utf8' }));

const spec = '# 設計\n\n## 1. 目的\n\n## 2. 止め方（FR-01、FR-02）\n\n3秒で止める\n\n## 3. 通知\n';
const plan = `# 停止 プラン

**Spec:** \`${SPEC}\`

設計書 2 と FR-01 を作る。

### Task 1: 止める

**Files:**
- Create: \`src/{stop,start}.ts\`、\`parts/**\`
- Modify: \`src/old.ts:10-20\`

- [x] **Step 1:** 書く
- [ ] **Step 2:** \`src/later.ts\` を見る

### Task 2: 記録

**Files:** Create \`src/log.ts\` ／ Test \`tests/log.test.ts\`

- [x] 書く
`;

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'collect-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('チェックと、予定とのファイルの違いを集める', () => {
  const dir = init('app');
  commit(dir, { 'src/old.ts': '1' });
  commit(dir, { [SPEC]: spec, [PLAN]: plan });
  const head = commit(dir, { 'src/stop.ts': '1', 'src/start.ts': '1', 'parts/a/b.json': '1', 'src/extra.ts': '1' });
  const out = collect(dir);
  expect(out).toMatchObject({ spec: SPEC, commit: head, dirty: false });
  expect(out.tasks).toEqual([
    { task: 1, title: '止める', line: 7, done: 1, total: 2, open: [{ line: 14, text: '**Step 2:** `src/later.ts` を見る' }] },
    { task: 2, title: '記録', line: 16, done: 1, total: 1, open: [] },
  ]);
  expect(out.changedUnplanned).toEqual(['src/extra.ts']);
  expect(out.plannedUnchanged).toEqual([
    { path: 'src/old.ts', line: 11 },
    { path: 'src/log.ts', line: 18 },
    { path: 'tests/log.test.ts', line: 18 },
  ]);
  expect(out.missingIds).toEqual(['FR-02']);
  expect(out.missingSections).toEqual([{ line: 3, title: '1. 目的' }, { line: 9, title: '3. 通知' }]);
});

it('プランのあとに変わった設計書の箇所を出す', () => {
  const dir = init('app');
  commit(dir, { [SPEC]: spec, [PLAN]: plan });
  commit(dir, { [SPEC]: spec.replace('3秒', '5秒') }, '5秒にする');
  const out = collect(dir);
  expect(out.specCommits).toMatchObject([{ subject: '5秒にする' }]);
  expect(out.specDiff).toContain('-3秒で止める\n+5秒で止める');
});

it('プランと実装が1つのコミットでも、変更ファイルを見つける', () => {
  const dir = init('app');
  commit(dir, { [SPEC]: spec, [PLAN]: plan, 'src/extra.ts': '1', 'src/log.ts': '1' });
  const out = collect(dir);
  expect(out.changedUnplanned).toEqual(['src/extra.ts']);
  expect(out.plannedUnchanged.map((f: { path: string }) => f.path)).not.toContain('src/log.ts');
});

it('--until のあとの作業を含めない', () => {
  const dir = init('app');
  commit(dir, { [SPEC]: spec, [PLAN]: plan });
  const end = commit(dir, { 'src/one.ts': '1' });
  commit(dir, { 'src/next.ts': '1', [PLAN]: plan.replace('- [ ]', '- [x]') });
  const out = collect(dir, '--until', end);
  expect(out.changedUnplanned).toEqual(['src/one.ts']);
  expect(out.tasks[0].done).toBe(1);
  expect(out.until).toBe(end);
});

it('サブモジュールの中の変更も調べる', () => {
  const part = init('part');
  commit(part, { 'src/log.ts': '1' });
  const dir = init('app');
  git(dir, 'submodule', 'add', '-q', part, 'lib/part');
  commit(dir, {});
  commit(dir, { [SPEC]: spec, [PLAN]: plan });
  commit(join(dir, 'lib/part'), { 'src/log.ts': '2', 'src/inside.ts': '1' });
  commit(dir, {});
  const out = collect(dir);
  expect(out.changedUnplanned).toEqual(['lib/part/src/inside.ts']);
  expect(out.plannedUnchanged.map((f: { path: string }) => f.path)).not.toContain('src/log.ts');
});

it('設計書のないプランと、コミットしていない変更を知らせる', () => {
  const dir = init('app');
  commit(dir, { [PLAN]: plan });
  write(dir, { 'src/new.ts': '1' });
  const out = collect(dir);
  expect(out).toMatchObject({ spec: null, dirty: true });
  expect(out.notes.join()).toContain('設計書');
});
