# @kumikijs/docs

Kumiki ドキュメントサイト（VitePress）。`spec/` と `guide/` を配信し、ブラウザ内 **Playground**（コンパイラ + ランタイムをブラウザで実行）と **WebMCP** ツールを備える。

## 開発

```sh
pnpm --filter @kumikijs/docs dev
pnpm --filter @kumikijs/docs build     # → docs/.vitepress/dist
pnpm --filter @kumikijs/docs preview
```

Playground は `@kumikijs/runtime/bundle?raw` を取り込むため、サイトのビルド前に runtime バンドルが必要。`pnpm exec turbo run build --filter=@kumikijs/docs` を使えば Turborepo の `dependsOn: ^build` によって runtime / compiler が自動で先にビルドされる。

## 検査

リンク切れのほか、次のものがあるとビルドが失敗します。

| 検査するもの | 範囲 |
|---|---|
| 印のとおりにならない `kumiki` のコードブロック | 全ページと、リポジトリの README、スキル |
| CLI が受け付けないコマンド | 全ページ |
| リンク先のページにない節へのリンク | 全ページ |
| ナビにもサイドバーにもないページ | サイト全体 |
| 存在しないページへの転送 | `public/_redirects` |
| ソースと食い違う、コード・ケイパビリティ・語・CLI のコマンド・MCP のツールの表 | 仕様書 |
| 日本語版と英語版での、節・コードの行・表の行・リストの項目の数の違い | 仕様書 |

Kumiki のコードブロックには、` ```kumiki ` の後ろに印を付けます。

| 印 | ブロックの内容 |
|---|---|
| なし | プログラム全体 |
| `fragment` | 定義。検査のときに `app` が加えられる |
| `part` | ページ内の `part` を合わせて 1 つのプログラムになる定義。`part ./other.md` は、そのページのプログラムの続き |
| `invalid E0201 W0222` | ちょうどこの診断が出る |
| `uncompiled <理由>` | この理由でコンパイルしない |

2 つの言語で数が違ってよい節には、`<!-- differs: 理由 -->` を書きます。仕様書の見出しには、両方の言語で同じ `{#id}` を付けます。

ビルドは、各ページの Markdown と、言語ごとのページ一覧 `llms.txt` も出力します。

## デプロイ（Cloudflare Workers）

サイトは `cloudflare.config.ts` で設定した静的アセットのみの Worker で、<https://kumikijs.dev> で配信する。**Workers Builds** が `main` への push で自動デプロイし、それ以外のブランチには Preview を作る。GitHub Actions ワークフローも、リポ側の Cloudflare secret も不要（Cloudflare が GitHub App 経由で認証を扱う）。

ビルド設定は `cloudflare.config.ts` には書けず、ダッシュボード（Worker `kumiki` → Settings → Builds）に置く:

| フィールド | 値 |
|---|---|
| Production branch | `main` |
| Root directory | `docs` |
| Build command | `pnpm exec turbo run build --filter=@kumikijs/docs` |
| Deploy command | `pnpm exec cf deploy .vitepress/dist` |
| Preview command | `pnpm exec cf previews deploy .vitepress/dist` |

`public/_headers` は、Workers が静的アセットに自動では付けないレスポンスヘッダーを設定する。

本番への手動デプロイ（`pnpm exec cf auth login` 済みの場合）:

```sh
cd docs
pnpm exec turbo run build --filter=@kumikijs/docs
pnpm exec cf deploy .vitepress/dist --dry-run
pnpm exec cf deploy .vitepress/dist
```
