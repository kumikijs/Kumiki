# 10.5 `kumiki dev` {#dev}

`kumiki dev` shows an app in a browser while it is written. Saving the program updates the page.

```sh
kumiki dev app.kumiki
```

It prints the address of the app.

```
kumiki dev — http://localhost:5173/
```

| Option | Meaning |
|---|---|
| `--port <n>` | The port. `5173` when left out, and a free one with `0` |
| `--base <path>` | The [base path](./build.md#base) |
| `--episode-log <path>` | Append the [episodes](./episodes.md) to a file |
| `--strict-a11y` | Treat problems of [accessibility](../lifecycle/accessibility.md) as errors |

- An error in the program is shown over the page, with the line.
- A `vite.config.ts` next to the program is used, except for `root`, `base` and `server.port`.

## 10.5.1 Hot Reload {#hot-reload}

When the program is saved, the running app is [disposed](./embedding.md#dispose), and the new one starts. The values of the `slot` definitions are carried over as follows.

| `slot` | Value in the new app |
|---|---|
| no modifier | The value it had |
| no modifier, and its type was changed | The initial value |
| no modifier, and the value does not meet the new [condition](../language/types.md#refinement) of its type | The initial value |
| [`transient`, `volatile`](../language/slots.md#modifiers) | The initial value |
| added | The initial value |

`init` and `app.start` run again. A value they write replaces the one that was carried over.

A page opened while the program has an error shows the error, and loads the app once a save repairs it.

## 10.5.2 The Panel {#panel}

The page has a panel with two tabs.

| Tab | Contents |
|---|---|
| Timeline | The [episodes](./episodes.md), with their steps |
| Inspector | The current values of the `slot` definitions, and the tiles on the page |

A [panic](../lifecycle/errors.md#panic) that no `error-boundary` receives is shown over the page. The [diagnostics](./embedding.md#diagnostics) of the runtime go to the console.
