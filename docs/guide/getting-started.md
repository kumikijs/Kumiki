# Getting Started

Install the CLI, write one file, and watch it run in a browser. Nothing else is required — no clone, no bundler config, no project scaffold.

## Install

```sh
npm i -g kumiki
# or, without installing
npx kumiki --help
```

Requires Node.js 24 or newer.

::: tip No install at all
The [Playground](./playground.md) runs the compiler and the runtime inside your browser. Pick an example, edit on the left, watch it render on the right.
:::

## Write an app

Save this as `app.kumiki`:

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

Four declarations: `slot` is the state, `reducer` turns an event into a state change, `tile` projects state to UI, and `app` names the entry point. [Your First App](./your-first-app.md) builds the same file line by line, and [Thinking in Kumiki](./thinking-in-kumiki.md) covers the remaining three layers.

## Run it

```sh
kumiki dev app.kumiki
# → kumiki dev — http://localhost:5173/
```

Open that URL and click `+1`. The dev server rebuilds on save and shows compile errors in an overlay.

When you want a static bundle instead:

```sh
kumiki build app.kumiki ./out
# → Wrote out/index.html, app.js, runtime/ (core, stdlib, tiles-layout,
#   tiles-input-button, tiles-text-heading, tiles-input-shared)
```

`out/` is a set of static files that any web server serves at the root of a host. `runtime/` carries only what this app touches — not just the tile families but the individual tiles, so the counter gets the button and the heading and none of the other fifteen. It ships about 28KB gzipped; an app that never routes, renders a table or runs an effect ships no code for them.

Add `--minify` to minify `app.js` and cut each of those modules down to what the app uses of it: about 17KB gzipped for the counter, at the cost of a readable `app.js`. Add `--bundle` to link `app.js` and those modules into one minified file (no `runtime/`): about 14KB gzipped for the counter, at the cost of a readable `app.js` and of a `runtime/` a returning visitor could have kept cached.

Add `--base /my-app/` when the app is served under a path rather than at the root of its host, as a project site is. The program stays as it is: its routes and links are paths [below the base](../spec/routing.md#_3-3-5-base-path).

## Verify it

`check` reads the file without running it:

```sh
kumiki check app.kumiki
# → ok
```

`smoke` mounts the app in a headless DOM and clicks through it, which catches the app that compiles and then renders nothing:

```sh
kumiki smoke app.kumiki
# → ok — mounted, rendered, 1 interaction(s), no runtime errors
```

Both are worth running before you ship. `kumiki` with no arguments lists the rest of the commands.

## When check fails

Every diagnostic carries a severity, a code and a position:

```
error E0103 undef-ref at 3:39: Reference to undefined name "total"
```

An `error` fails the check. A `warning` line is advisory: `check` prints it and still ends with `ok (1 warning)`. The code names the category. Look it up in the [error catalog](../spec/errors.md) — `E0103` there tells you the name resolves to nothing, which is a typo or a missing definition nine times out of ten. `kumiki fix app.kumiki E0103` proposes a patch for the codes that have one.

## Next

- [Your First App](./your-first-app.md) — the counter, one layer at a time
- [Recipes](./recipes.md) — reverse lookup from "I want to do X" to a working example
- [Examples](https://github.com/kumikijs/Kumiki/tree/main/packages/examples) — one file per feature, plus complete apps

::: details Working from a clone
Clone the repository when you want the examples, the benchmarks, or the compiler source. The workspace exposes the same CLI as `pnpm kumiki`, run from the repository root:

```sh
git clone https://github.com/kumikijs/Kumiki.git
cd Kumiki
pnpm install
pnpm kumiki check packages/examples/apps/01-counter/app.kumiki
```
:::

::: details Driving Kumiki from an AI agent
Point the agent at `kumiki skills`: `kumiki skills get author` is how to write a program, `debug` and `iterate` follow, `kumiki explain E0201` explains one diagnostic and `kumiki spec` lists the spec documents — all from the CLI you installed. To have an agent find them on its own, install the skill: `npx skills add kumikijs/Kumiki`.

`@kumikijs/mcp` exposes check, build, per-definition editing, the skills, diagnostic entries and the spec as MCP tools. See its [README](https://github.com/kumikijs/Kumiki/blob/main/packages/mcp/README.md) for a client configuration.
:::
