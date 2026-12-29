# プラン差分ダッシュボード 実装プラン

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 設計書・プラン・実装の差分を、Claude Code で確かめて記録し、手元の画面で根拠つきの一覧として見られるようにする。

**Architecture:** 候補集めは依存のない Node.js のスクリプト、判断は Claude Code のスキル、記録は対象のリポジトリの JSON。画面は Vite の開発サーバーに足した読み取り口から GitHub の中身を受け取る。記録の型と検査は `shared/` に1つだけ置く。

**Tech Stack:** Node.js 20 以上、TypeScript、Vite 5、React 18、Tailwind 3、Vitest 2

**Spec:** `docs/superpowers/specs/2026-12-29-plan-drift-dashboard-design.md`

## Global Constraints

- GitHub には書き込まない。トークンは `.env` の `GITHUB_TOKEN` だけに置き、画面に渡さない
- 「差分なし」と出すのは、記録があり、新しく、開いている差分がないときだけ
- 差分には、食い違う2か所以上の根拠を付ける
- 読み取りの結果は5分覚える。[再取得] は覚えた結果を使わない
- 記録は `docs/superpowers/drift/<プランのファイル名（.md を除く）>.json`

## Review Focus

1. 作業とプランが1つのコミットにまとめられた（squash）→ 変更ファイルが0件にならない（Task 2）
2. 古いまま開いている PR に、昔の版のプランがある → 既定のブランチの表示を上書きしない（Task 3）
3. 記録したコミットが GitHub にない → 「差分なし」でなく「確認が古い」（Task 3）
4. 根拠がサブモジュールの中にある → 部品のリポジトリの行を開く（Task 3）
5. 記録の引用が、実際の行と違う → 検査が断る（Task 1）

---

### Task 1: 記録の形と検査（設計書 5.3）

**Files:**
- Create: `shared/drift.ts`、`scripts/validate-drift.ts`、`tests/drift.test.ts`
- Modify: `package.json`、`package-lock.json`、`tsconfig.json`

**Interfaces:**
- Produces: `parseRecord(value: unknown): { record: DriftRecord } | { errors: string[] }`、型 `DriftRecord`、`Drift`、`Evidence`
- Produces: `checkEvidence(record, readFile: (path) => string | null): string[]`。引用がその行にないものを返す
- Produces: `npm run drift:validate -- <リポジトリ> <記録>`。終了コードは 0 が合格、1 が不合格

- [ ] **Step 1:** 失敗する試験を書く: 正しい記録を通す。項目の欠け、根拠が1か所だけ、根拠の `side` が1種類だけ、番号の重複、理由のない `accepted` を断る。引用が違う行を断る
- [ ] **Step 2:** 失敗を見てから書き、合格を見る
- [ ] **Step 3:** コミット

### Task 2: 候補を集めるスクリプト（設計書 5.1）

**Files:**
- Create: `.claude/skills/check-drift/collect.mjs`、`tests/collect.test.ts`

**Interfaces:**
- Produces: `node collect.mjs <リポジトリ> <プラン> [--until <コミット>]` → JSON（`spec`、`base`、`commit`、`dirty`、`tasks`、`plannedUnchanged`、`changedUnplanned`、`specCommits`、`specDiff`、`missingIds`、`missingSections`、`notes`）

- [ ] **Step 1:** 小さな git リポジトリを作る試験を書く: チェックの数、予定外と未変更、`{a,b}` と `**` の書き方、設計書の変更、サブモジュール、設計書のないプラン、squash、`--until`
- [ ] **Step 2:** 失敗を見てから書き、合格を見る
- [ ] **Step 3:** コミット

### Task 3: GitHub の読み取り（設計書 6、7）

**Files:**
- Create: `shared/report.ts`、`server/github.ts`、`server/report.ts`、`repos.json`、`tests/report.test.ts`
- Modify: `server/vitePlugin.ts`、`vite.config.ts`、`.env.example`
- Delete: `server/jiraProxy.ts`、`tests/jiraProxy.test.ts`

**Interfaces:**
- Consumes: `parseRecord`
- Produces: `buildReport(repos: string[], github: GitHub): Promise<Report>`、`GET /api/report[?fresh=1]` → `Report`
- Produces: `sortPlans(plans)`。差分あり → 確認が古い → 未確認 → 差分なし、同じ組は新しい順

- [ ] **Step 1:** GitHub の応答を差し替えた試験を書く: 4つの状態、確認が古い理由、形の合わない記録、PR の優先と、触っていない PR の無視、読めないリポジトリ、根拠のリンク（部品の中を含む）、回数の制限、トークンが応答に出ないこと
- [ ] **Step 2:** 失敗を見てから書き、合格を見る
- [ ] **Step 3:** コミット

### Task 4: 画面と、使わなくなるものの削除（設計書 6、8）

**Files:**
- Create: `src/components/PlanRow.tsx`、`src/components/DriftItem.tsx`
- Modify: `src/App.tsx`、`src/main.tsx`、`src/index.css`、`index.html`、`tailwind.config.js`、`tests/app.test.tsx`、`tests/setup.ts`、`vitest.config.ts`、`package.json`、`package-lock.json`
- Delete: `src/components/`（上の2つと `RenderErrorBoundary.tsx` のほか）、`src/hooks/`、`src/services/`、`src/types/`、`src/utils/`、`tests/builders.ts`、`tests/fakeJira.ts`、`tests/jiraApi.test.ts`、`tests/utils.test.ts`

- [ ] **Step 1:** 画面の試験を書く: 合計、並び、根拠の開閉とリンク、確認が古い、未確認、差分なし、意図した差分、確かめていないこと、読めないリポジトリ、[再取得]、読み取りの失敗
- [ ] **Step 2:** 失敗を見てから書き、合格を見る。`npm run build` が成功
- [ ] **Step 3:** コミット

### Task 5: 確認のスキルと説明（設計書 5.2、10）

**Files:**
- Create: `.claude/skills/check-drift/SKILL.md`
- Modify: `README.md`

- [ ] **Step 1:** 手順、差分にしないもの、`accepted` の引き継ぎ、記録の検査をスキルに書く。README を書き直す
- [ ] **Step 2:** コミット

### Task 6: 実物で確かめる（設計書 9）

**Files:**
- Create: `docs/superpowers/drift/2026-12-29-plan-drift-dashboard.json`

ほかの2つのリポジトリにも、それぞれの記録を足す。

- [ ] **Step 1:** スキルの手順で、VC環境の2つ、仮想リモートIO、このプランを確認して記録する。設計書 9 の2つの差分が出ること
- [ ] **Step 2:** GitHub に送り、`npm run dev` の画面で、4つのプランと根拠のリンクを確かめる
- [ ] **Step 3:** 全体を読み直して直す。PR の説明を書き直す
