# Kumiki Examples

English · [日本語](./README.ja.md)

This directory is the set of working examples for Kumiki. As an operating policy, every time a question, issue, or bug report comes in, an example is added here, keeping the state where "looking at the repository resolves your question".

All examples have parsing, type checking, and build verified in CI (→ [packages/tests](../tests/)). Broken examples are not merged.

## Structure

### `features/` — per-feature minimal examples

One feature per file (or per directory, where the feature is a program in several files). It shows each element of the language with a minimal app focused on just that. A catalog for instantly answering "how do I write this syntax again?".

Each file name starts with a number of its own, which is the order the [playground](../../docs/guide/playground.md) lists them in. [`features/README.md`](./features/README.md) says what each one explains, topic by topic.

### `regressions/` — reproductions of bugs

The smallest program that showed a bug, with a scenario that pins the correct behavior. A file is named for the behavior it pins, without a number: `refused-bind.kumiki`, with `refused-bind.scenario.json` beside it. CI checks these the way it checks the rest, and the playground does not list them.

### `apps/` — complete apps ordered by size

From small to large. Shows how features combine in real apps.

<!-- apps:start -->

| App | Lines | Main takeaways |
|---|---|---|
| [01-counter](./apps/01-counter/) | 25 lines | slot / reducer / tile / events |
| [02-todomvc](./apps/02-todomvc/) | 183 lines | a `Map` of todos, filters, a form with `bind` and `error(field=…)`, localStorage persistence |
| [03-blog](./apps/03-blog/) | 445 lines | routing, HTTP fetch, suspense |
| [04-issue-tracker](./apps/04-issue-tracker/) | 757 lines | CRUD, `Map`, `Option` variants, forms, dates |
| [05-project-management](./apps/05-project-management/) | 1253 lines in 12 files | a program split by feature, nested data, kanban, comments, tags, theme switching |
| [06-expenses](./apps/06-expenses/) | 56 lines | aggregation with `Map` + `fold`, `Int.parse`, a filter that leaves the total alone |
| [07-http](./apps/07-http/) | 49 lines | `app.http` (base URL, a header from a slot, `on-401`, timeout) and `retry=exponential(…)` |
| [08-ssr-hydration](./apps/08-ssr-hydration/) | 42 lines | the SSR snapshot, `volatile` slots, interaction after hydration |

<!-- apps:end -->

## How to run

Every command below is run **from the repository root**.

```sh
# Type check
pnpm kumiki check packages/examples/apps/01-counter/app.kumiki

# Build (outputs index.html / app.js / runtime/ — only the runtime modules the app uses)
pnpm kumiki build packages/examples/apps/01-counter/app.kumiki ./out

# Mount it in a headless DOM and interact with it
pnpm kumiki smoke packages/examples/apps/01-counter/app.kumiki

# Replay the app's acceptance criteria
pnpm kumiki run packages/examples/apps/01-counter/app.kumiki packages/examples/apps/01-counter/scenario.json
```

`check` and `build` answer for syntax, types, and codegen only. Whether an app mounts and survives interaction is what `smoke` and `run` answer for — see [the verification tiers](../../docs/spec/testing.md).
