# What is Kumiki?

Kumiki is a declarative language for writing web apps, and the tool that compiles it into an app that runs in the browser. It is designed for code that an AI writes and edits.

An app is a set of short definitions like these, which make a button that counts up:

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

| Definition | How to read it |
|---|---|
| `slot count` | There is a state named `count`, and it starts at `0` |
| `reducer inc` | When `IncBtn` is clicked, add 1 to `count` |
| `tile IncBtn` / `tile App` | A button, and a screen with a heading above that button |
| `app Counter` | Opening `/` shows `App` |

You write no JavaScript, no JSX and no CSS files. `kumiki build` turns this text into an app made of static files.

## How it differs from other frameworks

| | React and similar | Kumiki |
|---|---|---|
| **What you write** | Components, and the JavaScript that connects them | Only [7 kinds of definition](./thinking-in-kumiki.md#layers) |
| **State** | `useState` in each component, stores, Context | Only `slot`. One command lists every state |
| **Requests and storage** | Asynchronous code in `useEffect` or a handler | Declared as an `effect`, along with its debounce, its retries and what happens to a stale response |
| **Input validation** | Validation functions or schemas, with the messages shown separately | Written as a condition on the type, which decides the messages and holds the submit back |
| **Editing** | Rewriting the text of a file | Replacing a definition by its name. An edit that adds an error is not written |
| **Checking that it works** | Choosing and combining test tools | Type checking, a startup check, tests and scenario runs come with the CLI |

[Thinking in Kumiki](./thinking-in-kumiki.md) explains why it has this shape, and [Benchmarks](./benchmarks.md) has the measured sizes and editing costs.

## What it suits {#fit}

- Apps that an AI agent builds and keeps changing
- Screens made mostly of state and requests, such as forms, lists, admin screens and dashboards
- A self-contained widget on an existing page ([Embedding an App](./embedding.md))

UI libraries such as React components cannot be used as parts of the screen, and the DOM is the only thing Kumiki renders to. Until version 1.0, a minor version may contain incompatible changes.

## Where to go next

| To | Read |
|---|---|
| Install it and run an app | [Getting Started](./getting-started.md) |
| Build an app that uses all 7 kinds of definition | [Your First App](./your-first-app.md) |
| See what differs from React, and why | [Thinking in Kumiki](./thinking-in-kumiki.md) |
| See complete apps, running, with their code | [Showcase](../showcase.md) |
| Try it without installing anything | [Playground](./playground.md) |
