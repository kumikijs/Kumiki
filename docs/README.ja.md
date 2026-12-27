# @kumikijs/docs

Kumiki ドキュメントサイト（VitePress）。`spec/` と `guide/` を配信し、ブラウザ内 **Playground**（コンパイラ + ランタイムをブラウザで実行）と **WebMCP** ツールを備える。

## 開発

```sh
pnpm --filter @kumikijs/docs dev
pnpm --filter @kumikijs/docs build     # → docs/.vitepress/dist
pnpm --filter @kumikijs/docs preview
```

Playground は `@kumikijs/runtime/bundle?raw` を取り込むため、サイトのビルド前に runtime バンドルが必要。`pnpm exec turbo run build --filter=@kumikijs/docs` を使えば Turborepo の `dependsOn: ^build` によって runtime / compiler が自動で先にビルドされる。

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
