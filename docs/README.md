# @kumikijs/docs

The Kumiki documentation site (VitePress). It serves `spec/` and `guide/` and includes an in-browser **Playground** (running the compiler + runtime in the browser) and **WebMCP** tools.

## Development

```sh
pnpm --filter @kumikijs/docs dev
pnpm --filter @kumikijs/docs build     # → docs/.vitepress/dist
pnpm --filter @kumikijs/docs preview
```

The Playground imports `@kumikijs/runtime/bundle?raw`, so the runtime bundle must exist before the site is built. Use `pnpm exec turbo run build --filter=@kumikijs/docs` — Turborepo's `dependsOn: ^build` builds the runtime and compiler first automatically.

## Checks

The build fails on a dead link, and on each of these:

| What | Where |
|---|---|
| a `kumiki` block that is not what it is marked as | every page, and the READMEs and skills of the repository |
| a command line that the CLI would refuse | every page |
| a link to a section that its page does not have | every page |
| a page that no nav or sidebar lists | the whole site |
| a redirect that leads to no page | `public/_redirects` |
| a table of codes, capabilities, words, CLI verbs or MCP tools that disagrees with the source | the spec |
| sections, lines of code, table rows or list items that differ between the two languages | the spec |

A block of Kumiki is marked by the words after ` ```kumiki `:

| Mark | The block |
|---|---|
| none | a whole program |
| `fragment` | definitions, which an `app` is added to |
| `part` | definitions of the one program that the `part` blocks of the page make together. `part ./other.md` goes on with the program of that page |
| `invalid E0201 W0222` | has exactly these diagnostics |
| `uncompiled <reason>` | is not compiled, for this reason |

Where the two languages need a different number of something, write `<!-- differs: <reason> -->` in the section. In the spec, a heading has the same `{#id}` in both.

The build also writes the Markdown of each page beside it, and an `llms.txt` that lists them for each language.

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
