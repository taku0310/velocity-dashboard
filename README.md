# Velocity Dashboard

Jira スプリント実績分析ダッシュボード。React + TypeScript + Vite + Tailwind CSS + Recharts で構築。

## 主な機能

### 上司向け
- **Story Points 達成率**
- **Velocity 推移**（過去6スプリント）
- **見積もり精度**
- **担当者別パフォーマンス**
- **スプリント結果サマリー**（自動生成）

### チーム向け
- **バーンダウングラフ**
- **見積もり精度の散布図**
- **全課題一覧**（検索・ステータスフィルタ）
- **ワークログ詳細**

### 共通
- ビューモード切り替え（上司向け / チーム向け）
- スプリント選択
- Markdown レポートのエクスポート
- Jira API 失敗時のモックデータフォールバック
- 課題とスプリントの編集（ブラウザに保存。Jira には書き込みません）

## セットアップ

```bash
npm install
cp .env.example .env
# .env を編集して Jira 接続情報を設定
npm run dev
```

http://localhost:5173 を開きます。

### 環境変数

| 変数 | 説明 | デフォルト |
|------|------|-----------|
| `VITE_DATA_SOURCE` | `jira-api` または `mock` | `jira-api` |
| `VITE_USE_MOCK_FALLBACK` | API 失敗時にモックを使うか | `true` |
| `VITE_JIRA_INSTANCE_URL` | Jira インスタンス URL | — |
| `VITE_JIRA_BOARD_ID` | デフォルトボード ID | — |
| `JIRA_ALLOWED_HOSTS` | Jira の中継で `*.atlassian.net` のほかに許すホスト名（カンマ区切り） | — |

## ログイン

ログイン画面で以下を入力します。

- Jira インスタンス URL（例: `https://your-domain.atlassian.net`）
- Email
- Jira API Token（[トークン生成](https://id.atlassian.com/manage-profile/security/api-tokens)）
- ボード ID

Jira を持っていない場合は **「モックデータで試す」** ボタンでサンプル表示できます。

## ビルド・デプロイ

```bash
npm run build
# → dist/ が生成される
```

### 公開するとき

ブラウザから Jira を直接呼ぶと断られるため、画面と同じサーバーの `/api/jira` を通して読みます。

| 公開先 | 中継 |
|--------|------|
| `npm run dev` / `npm run preview` | `server/vitePlugin.ts`（設定は不要） |
| Netlify | `netlify/functions/jira.ts`（設定は不要） |
| Vercel | `api/jira.ts`（設定は不要） |
| そのほか | `server/jiraProxy.ts` の `handleJiraProxy` を `/api/jira` で動かす。`dist/` だけを置くと、モックデータしか使えません |

中継は、読み取りだけを `*.atlassian.net` の API に渡し、内容を保存しません。独自ドメインの Jira は `JIRA_ALLOWED_HOSTS` に加えます。

## 集計の決まり

- 完了と数えるのは、そのスプリントの期間内（Jira で閉じた日時まで）に終わった課題だけです。持ち越した課題は、終わったスプリントで1回だけ数えます。
- エピックは、課題の件数に入れません。
- ポイントの項目は、ボードの見積もりの設定から決めます。見つからなければ、項目名（Story Points など）で探します。

## テスト

```bash
npm test
```

## ディレクトリ構成

```
src/
├── components/   # React コンポーネント
├── hooks/        # カスタムフック（認証・データ取得）
├── services/     # Jira API クライアント・モックデータ
├── utils/        # 集計・階層・日付・保存・書き出し
├── types/        # TypeScript 型定義
├── App.tsx
├── main.tsx
└── index.css
```

## セキュリティ

- API Token は **セッションストレージ** に保存（タブを閉じれば破棄）
- API Token は `/api/jira` の中継を通って Jira に届きます。中継を置くサーバーは、信頼できるものにしてください
- localStorage には、Jira から取得したデータのキャッシュ（5分）と画面での編集を、サイト・アカウント・ボードごとに分けて保存します。ログアウトすると消えます
- HTTPS Jira インスタンスのみ推奨
