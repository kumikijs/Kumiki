# @kumikijs/docs

The Kumiki documentation site (VitePress). It serves `spec/` and `guide/` and includes an in-browser **Playground** (running the compiler + runtime in the browser) and **WebMCP** tools.

## Development

```sh
pnpm --filter @kumikijs/docs dev
pnpm --filter @kumikijs/docs build     # → docs/.vitepress/dist
pnpm --filter @kumikijs/docs preview
```

The Playground imports `@kumikijs/runtime/bundle?raw`, so the runtime bundle must exist before the site is built. Use `pnpm exec turbo run build --filter=@kumikijs/docs` — Turborepo's `dependsOn: ^build` builds the runtime and compiler first automatically.

## Deploy (Cloudflare Workers)

The site is an assets-only Worker configured by `cloudflare.config.ts` and served at <https://kumikijs.dev>. **Workers Builds** deploys it on push to `main` and gives every other branch a Preview. There is no GitHub Actions workflow and no repo-side Cloudflare secret — Cloudflare authenticates through its GitHub App connection.

`cloudflare.config.ts` does not hold the build settings; they live in the dashboard (Worker `kumiki` → Settings → Builds):

| Field | Value |
|---|---|
| Production branch | `main` |
| Root directory | `docs` |
| Build command | `pnpm exec turbo run build --filter=@kumikijs/docs` |
| Deploy command | `pnpm exec cf deploy .vitepress/dist` |
| Preview command | `pnpm exec cf previews deploy .vitepress/dist` |

`public/_headers` sets the response headers that Workers does not add to static assets by itself.

Manual deploy to production (requires `pnpm exec cf auth login`):

```sh
cd docs
pnpm exec turbo run build --filter=@kumikijs/docs
pnpm exec cf deploy .vitepress/dist --dry-run
pnpm exec cf deploy .vitepress/dist
```
