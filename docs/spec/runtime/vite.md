# 10.6 The Vite Plugin {#vite}

With `@kumikijs/vite`, a project that [Vite](https://vite.dev) builds can import a `.kumiki` file.

```ts
// vite.config.ts
import { kumiki } from "@kumikijs/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [kumiki()] });
```

A file of the project then shows the app.

```ts
import { mount } from "@kumikijs/runtime";
import App from "./app.kumiki";

mount(App, document.getElementById("root")!);
```

| Export of a `.kumiki` file | Value |
|---|---|
| `default` | One app, which everything that imports the file shares |
| `createApp` | A function that makes an app with a state of its own |

- Importing shows nothing by itself. Show the app with [`mount`](./embedding.md#mount) or [`defineKumikiElement`](./embedding.md#element) of `@kumikijs/runtime`.
- A program in a [folder](../language/program.md#files) is imported by the folder, whose name ends in `.kumiki`.
- An error in the program is shown by Vite, with the file and the line.
- `"./app.kumiki?raw"` is the text of the file, as with any other file.
- The built page contains only the parts of the runtime that its apps use.

## 10.6.1 Options {#options}

`kumiki()` takes a record of these options.

| Option | Type | When left out | Meaning |
|---|---|---|---|
| `types` | `boolean` | `false` | Write a file of [types](#types) next to the program |
| `strictA11y` | `boolean` | `false` | The same as [`kumiki check --strict-a11y`](../tools/cli.md#check) |
| `strictIcons` | `boolean` | `false` | The same as `kumiki check --strict-icons` |
| `strictSelectorId` | `boolean` | `false` | The same as `kumiki check --strict-selector-id` |
| `base` | `string` | `base` of Vite | The [base path](./build.md#base), when the pages are at another path than the assets |
| `bundle` | `boolean` | `false` | Put the whole runtime in each module. Use it only for a module that must run without `@kumikijs/runtime` |
| `slotTypeKeys` | `boolean` | `false` | Used by [`kumiki dev`](./dev.md) |

## 10.6.2 Types {#types}

Write this line once in the project, and TypeScript knows what a `.kumiki` import exports.

```ts
/// <reference types="@kumikijs/vite/client" />
```

With `types: true`, `app.kumiki.gen.ts` is written next to `app.kumiki`.

| Type in the file | Contents |
|---|---|
| `KumikiSlots` | The values of the `slot` definitions |
| `KumikiProviders` | The [implementation of each capability](../stdlib/capabilities.md#providers), with the types of the request and the result |

```ts
import App from "./shop.kumiki";
import type { KumikiProviders } from "./shop.kumiki.gen";

const providers: KumikiProviders = {
  "payments.charge": async ({ amount }) => {
    const answer = await fetch("/charge", { method: "POST", body: String(amount) });
    return { kind: "ok", value: { id: await answer.text() } };
  },
};
```
