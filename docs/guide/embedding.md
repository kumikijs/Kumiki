# Embedding an App

`kumiki build` makes a page that is the app and nothing else. To show an app inside a page that something else builds, import the app as a module and mount it where it goes. Which module depends on what builds the page:

| The page is built by | Import |
|---|---|
| Vite, as in most Vue, Svelte, Astro and React projects | the `.kumiki` file, with [`@kumikijs/vite`](#in-a-project-vite-builds) |
| [Next.js](#in-next-js), or another bundler | what `kumiki build --module` writes |
| [nothing](#on-a-page-no-tool-builds) | what `kumiki build --module` writes |

Neither import mounts anything by itself.

## In a project Vite builds

```sh
npm i @kumikijs/runtime
npm i -D @kumikijs/vite
```

```ts
// vite.config.ts
import { kumiki } from "@kumikijs/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [kumiki()] });
```

```ts
import { mount } from "@kumikijs/runtime";
import { createApp } from "./widgets/counter.kumiki";

const { dispose } = mount(createApp(), document.querySelector<HTMLElement>("#counter")!, { router: "memory" });
```

- `createApp()` makes an app with a state of its own. The default export is one app, which everything that imports the file shares.
- `router: "memory"` keeps the app off the address bar, which belongs to the page around it.
- `dispose()` stops the app. Call it when the page takes the element away.

[Runtime §10.8.1](../spec/runtime.md#_10-8-1-vite-plugin-kumikijs-vite) lists the plugin's options, and how to give a `.kumiki` import its types.

## In Next.js

Next.js does not build with Vite, so it cannot take the plugin. It imports the module that the CLI writes, which needs no loader and nothing in `next.config`:

```sh
npm i -D kumiki
```

```json
{
  "scripts": {
    "kumiki": "kumiki build widgets/counter.kumiki generated/counter --module",
    "dev": "npm run kumiki && next dev",
    "build": "npm run kumiki && next build"
  }
}
```

An app needs a DOM to mount in, so a client component mounts it once it is on the page:

```tsx
// app/counter.tsx
"use client";

import { useEffect, useRef } from "react";
import { createApp, mount } from "../generated/counter/app.js";

export function Counter() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const { dispose } = mount(createApp(), host.current, { router: "memory" });
    return dispose;
  }, []);
  return <div ref={host} />;
}
```

Any page can then render `<Counter />`, more than once if it likes: each one is an app of its own. `app.d.ts`, beside the module, gives the imports their types, and the `package.json` there says that the files are ES modules, so your own can say what your project needs.

While `next dev` runs, `npm run kumiki` builds the app again after an edit, and reloading the page shows it. The directory is made from the source each time, so it can stay out of Git.

The same module and component work with any other bundler, and with any framework that has a hook for "is on the page" and one for "leaves it".

## On a page no tool builds

A browser loads the module as it is. `--bundle` makes it one file:

```sh
kumiki build widgets/counter.kumiki public/counter --module --bundle
```

```html
<div id="counter"></div>
<script type="module">
  import { createApp, mount } from "/counter/app.js";

  mount(createApp(), document.querySelector("#counter"), { router: "memory" });
</script>
```

## As a custom element

`defineKumikiElement` registers the app as a tag, which any markup can hold. It mounts the app where the tag is, turns attributes into slots, and disposes the app with the element. It is an export of `@kumikijs/runtime`, for a `.kumiki` import, and of the module `--module` writes: [Runtime §10.9.1](../spec/runtime.md#_10-9-1-web-component-embedding-definekumikielement).
