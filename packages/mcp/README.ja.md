# @kumikijs/mcp

[English](./README.md) · 日本語

Kumiki コンパイラと AI 編集ツールチェインを **MCP（Model Context Protocol）サーバー**として公開する。エディタや AI エージェントから、Kumiki プログラムの検査・ビルド・ナビゲーション・編集・仕様参照を行える。

## ツール

<!-- tools:start -->

| ツール | 用途 |
|---|---|
| `kumiki_check` | `source` または `path` をパース + 型検査し、診断を返す |
| `kumiki_build` | 自己完結 JS モジュールへコンパイル（runtime インライン）。`outDir` を付けると `kumiki build` と同じファイルを書き出す |
| `kumiki_smoke` | headless DOM に mount して UI を操作し、ランタイム例外・空描画・未処理 rejection を検出（check/build では捕まらない層） |
| `kumiki_run_scenario` | シナリオ（操作列 + 状態アサーション）でアプリを駆動し、trace を返す。各ステップのエラー・変わった slot・emit した effect とその入力、失敗したステップではページのテキストを含む。人を介さない生成→実行→観測→修正ループの土台 |
| `kumiki_test` | ファイルの `test` 定義を実行し、合否レポートを返す |
| `kumiki_list` | ファイル内の定義一覧（layer で絞り込み可） |
| `kumiki_view` | 定義 1 件の表示（`withDeps` で依存も） |
| `kumiki_refs` | 定義への参照箇所を検索 |
| `kumiki_add` / `kumiki_replace` / `kumiki_edit` / `kumiki_remove` / `kumiki_rename` | 定義の編集。パスにプログラムが無ければ、最初の `kumiki_add` が作る |
| `kumiki_patch_apply` | 複数の編集を 1 つの書き込みとして適用し、最後に一度だけ検証する |
| `kumiki_fix` | 修復可能な診断の自動パッチ案を提示 |
| `kumiki_auto_patch` | 失敗している `test` 1 つからファイルを修復する。提案のみ、または `apply` で書き込み |
| `kumiki_history` / `kumiki_revert` | 定義に触れた op ログの項目と、その 1 件または複数件の取り消し |
| `kumiki_lock` / `kumiki_unlock` | エージェントに定義を予約し、解除する。エージェントは編集の `author` で名乗る |
| `kumiki_episode_list` / `kumiki_episode_tail` / `kumiki_episode` | ファイルの隣に記録された実行時 episode。要約の一覧、直近の全体、または id を指定した 1 件 |
| `kumiki_skills_list` / `kumiki_skills_get` | Kumiki を書くためのスキル（`author` / `debug` / `embed` / `iterate`）。1 行に 1 つの一覧、または `kumiki skills get` が出力する 1 つの全文 |
| `kumiki_explain` | `kumiki explain` が出力するもの：エラーカタログの診断の項目（`E0201`） |
| `kumiki_spec_list` / `kumiki_spec_get` / `kumiki_spec_search` | 仕様書。1 行に 1 ページの一覧、`kumiki spec` が出力する 1 ページか 1 節の本文、節の検索 |

<!-- tools:end -->

## 起動

MCP クライアント（例: Claude Code）の設定。`npx` がサーバーを取得して実行します。Node 24 以降が必要です:

```json
{
  "mcpServers": {
    "kumiki": {
      "command": "npx",
      "args": ["-y", "@kumikijs/mcp"]
    }
  }
}
```

サーバーをプロジェクトの Kumiki のバージョンに揃えるには、プロジェクトにインストールし（`npm i -D @kumikijs/mcp`）、代わりにその bin を実行します: `"args": ["kumiki-mcp"]`。

このリポジトリの clone からは、ソースのまま起動できます:

```sh
pnpm --filter @kumikijs/mcp start
```

```json
{
  "mcpServers": {
    "kumiki": {
      "command": "node",
      "args": ["packages/mcp/src/server.ts"]
    }
  }
}
```

スキルと仕様は `@kumikijs/cli` のビルドに同梱されたものなので、答えはインストールされたバージョンと一致します。別の仕様の写しを読ませるには、環境変数 `KUMIKI_SPEC_DIR` を設定します。
