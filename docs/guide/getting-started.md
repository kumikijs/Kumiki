# Getting Started

::: tip Try it without installing
You can try Kumiki in the [Playground](./playground.md).
:::

## Install

With Node.js 24 or later installed, run:

```sh
npm i -g kumiki
```

## Write an app

Save this as `app.kumiki`:

```kumiki
slot count : Int = 0

reducer inc on=ui.click(IncBtn) do= count := count + 1

tile IncBtn = button(text="+1")
tile App    = column(heading("Count: " + count.show), IncBtn)

app Counter
    caps   = []
    routes = {"/" -> App}
    init   = []
```

::: details What does this code do?

It makes a counter.

There are four declarations. `slot` declares the state `count`, `reducer` changes the state when it receives an event, `tile` projects the state to UI, and `app` names the entry. There are 7 kinds of declaration in all, and [Your First App](./your-first-app.md) uses each of them in turn.
:::

## Run it

```sh
kumiki dev app.kumiki
# → kumiki dev — http://localhost:5173/
```

Open `http://localhost:5173` and click `+1`. That is a working counter.

When you want static files, build it:

```sh
kumiki build app.kumiki ./out
# → Wrote out/index.html, app.js, runtime/
```

`out/` is a set of static files that any web server can serve, at the root of a host. To serve it under a path, such as `https://name.example/my-app/`, build it with `--base /my-app/` ([Base path](../spec/runtime/build.md#base)). `runtime/` holds only the button and the heading that the counter uses, and no other tiles. An app that uses no routing, table or effect ships no code for them.

Images and other files go in a folder named `public`, next to `app.kumiki`. `image(src="logo.svg", alt="Logo")` shows `public/logo.svg`, in `kumiki dev` and in what you build ([more](../spec/runtime/build.md#public)).

## Check that it is right

`check` checks the syntax, the types and the references without running the code:

```sh
kumiki check app.kumiki
# → ok
```

`smoke` mounts the app in a headless DOM and operates it, to confirm that nothing throws and that the screen is not empty:

```sh
kumiki smoke app.kumiki
# → ok — mounted, rendered, 1 interaction(s) on 1 of 1 route(s), no runtime errors
```

`kumiki test` and `kumiki run` confirm that the app does what you expect. [Verifying an App](./verifying.md) explains when to use which.

## When check fails

A diagnostic has a severity, a code and a position. Writing `count + total` for `count + 1` gives this one:

```
error E0103 undef-ref at 3:54: Reference to undefined name "total"
```

`kumiki explain E0103` and the [list of codes](../spec/errors/diagnostics.md#codes) say what an error means and how to fix it. For an error that can be fixed automatically, `kumiki fix app.kumiki` proposes a patch.

## Next

- [Your First App](./your-first-app.md) — build a counter, one layer at a time
- [Showcase](../showcase.md) — see complete apps running, with their code
- [Playground](./playground.md) — learn each feature by trying it

::: details Driving Kumiki from an AI agent
Have the agent run `kumiki skills`. It lists what to read for writing, debugging, verifying and embedding a program. To let an agent find this on its own, install the skill:

```sh
npx skills add kumikijs/Kumiki
```

[Using Kumiki with an AI Agent](./ai-agents.md) has the Claude Code plugin, what to write in `AGENTS.md`, and the MCP server's configuration.
:::
