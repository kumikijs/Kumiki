# Kumiki

English · [日本語](./README.ja.md)

**A web framework of AI, by AI, for AI.** Definitions interlock like Japanese joinery (_kumiki_) — no nails, no glue, no hidden state — so AI can write, edit, and reassemble an app in parallel without breaking it.

```kumiki
slot count : Int = 0

reducer inc on=ui.click(IncBtn) do= count := count + 1

tile IncBtn = button(text="+1", onClick=inc)
tile App    = column(heading("Count: " + count.show), IncBtn)

app Counter
    caps   = []
    routes = {"/" -> App}
    init   = []
```

Kumiki has none of the "optimized for human cognition" machinery like JSX, Hooks, dependency arrays, or Providers. Instead, it represents an app as a set of independent definitions across **7 layers** (type / slot / effect / reducer / tile / fn / app). Syntax overhead is small, dependencies between definitions are explicit, and AI can safely edit parts of it.

## Why Kumiki

Cross-vendor measurements (Claude / Codex / Gemini) show that, from the specification alone, LLMs write Kumiki apps of up to ~1,000 lines that do what their task asks, scored by hidden acceptance scenarios; logic built on HTTP effects is where the spec alone falls short, and with the CLI in the loop, the agents that run their own scenarios pass every task. Token efficiency is also high: an equivalent app is roughly 1.4–2.0× smaller than React (tokens / lines). See [packages/benchmarks](./packages/benchmarks/).

## Repository layout

| Directory | Role |
|---|---|
| [`docs/`](./docs/) | Documentation site (VitePress). `spec/` (**normative spec**) · `guide/` (tutorials). Japanese pages under `ja/`. |
| [`packages/`](./packages/) | The published packages, plus examples, integration tests, and benchmarks (see [Packages](#packages)) |

## Quick Start

Write a `.kumiki` file, then:

```sh
npm i -g kumiki
kumiki dev app.kumiki        # serve it with hot reload
kumiki check app.kumiki      # typecheck and report diagnostics
kumiki build app.kumiki ./out
```

[Getting Started](./docs/guide/getting-started.md) walks through that first file, and [Your First App](./docs/guide/your-first-app.md) builds it one layer at a time.

### With an AI agent

What an agent needs in order to write Kumiki ships with the CLI: `kumiki skills` lists it, and it matches the version installed. Install the skill that points an agent there:

```sh
npx skills add kumikijs/Kumiki
```

In Claude Code, the same skill is a plugin:

```text
/plugin install kumiki --marketplace kumikijs/Kumiki
```

[Using Kumiki with an AI Agent](./docs/guide/ai-agents.md) has the rest: a line for `AGENTS.md`, and the MCP server.

Working on Kumiki itself, from a clone:

```sh
pnpm install
pnpm build          # build all packages
pnpm test           # all tests
pnpm kumiki check packages/examples/apps/01-counter/app.kumiki
```

## Packages

Every published package releases at the same version.

| Package | Contents |
|---|---|
| [`kumiki`](./packages/kumiki/) | The `kumiki` command. Install this one |
| [`@kumikijs/cli`](./packages/cli/) | The commands behind it: build / dev / check / smoke / test / run / replay / skills / explain / spec, and the AI-editing verbs (list / view / refs / add / replace / remove / rename / edit / patch / lock / unlock / fix) |
| [`@kumikijs/compiler`](./packages/compiler/) | lexer, parser, typechecker, codegen |
| [`@kumikijs/runtime`](./packages/runtime/) | DOM runtime (signal graph, mount, effect dispatch, SSR, smoke and scenario runner) |
| [`@kumikijs/vite`](./packages/vite/) | Vite plugin: `import App from "./app.kumiki"` in any Vite project |
| [`@kumikijs/mcp`](./packages/mcp/) | MCP server exposing the compiler, AI editing, and spec search as tools |
| [`@kumikijs/syntax`](./packages/syntax/) | TextMate grammar for Shiki, VitePress, and VS Code |
| [`@kumikijs/icons`](./packages/icons/) | Built-in icon set, bundled by the CLI and the Vite plugin |

Not published: [`examples`](./packages/examples/) (working programs, the fixtures every package tests against), [`tests`](./packages/tests/) (integration tests across compiler, runtime, and CLI), [`e2e`](./packages/e2e/) (real-browser tier), [`benchmarks`](./packages/benchmarks/).

## Operating model

This repository aims for a state where "**looking at it resolves every question**". Questions, issues, and bug reports are, as a rule, **answered by adding examples and tests**. Every example is compiled, mounted, and driven through its scenario in CI ([packages/tests/](./packages/tests/)). See [CONTRIBUTING.md](./CONTRIBUTING.md) for details.

## License

[Apache-2.0](./LICENSE). See [NOTICE](./NOTICE) for the copyright notice.
