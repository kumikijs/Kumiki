# Embedding an App

To show a Kumiki app inside another page, import it as a module and mount it where it goes.

| The page is built by | Import |
|---|---|
| Vite, as in most Vue, Svelte, Astro and React projects | the `.kumiki` file |
| [Next.js](#in-next-js), or another bundler | what `kumiki build --module` writes |
| [nothing](#on-a-page-no-tool-builds) | what `kumiki build --module` writes |

## In a project Vite builds

```sh
npm i @kumikijs/runtime
npm i -D @kumikijs/vite
```

::: code-group

```ts [vite.config.ts]
import { kumiki } from "@kumikijs/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [kumiki()] });
```

:::

```ts
import { mount } from "@kumikijs/runtime";
import { createApp } from "./widgets/counter.kumiki";

const { dispose } = mount(createApp(), document.querySelector<HTMLElement>("#counter")!, { router: "memory" });
```

- `createApp()` makes an app with a state of its own.
- `router: "memory"` runs the app without touching the address bar, the title or the `<body>` of the page.
- `dispose()` stops the app. Call it when the page takes the element away.

The page gives the app data, and hears of it, through the app's slots:

```ts
const counter = mount(createApp(), target, {
  router: "memory",
  slots: { count: 3 },
  onSlots: { count: (value) => console.log("the app changed count to", value) },
});

counter.setSlots({ count: 10 });
```

See [Data Between the Page and the App](../spec/runtime/embedding.md#slots).

[The Vite plugin](../spec/runtime/vite.md) lists the plugin's options, and how to give a `.kumiki` import its types.

## In Next.js

Next.js does not build with Vite, so it cannot take the plugin. It imports the module that the CLI writes.

```sh
npm i -D kumiki
```

::: code-group

```json [package.json]
{
  "scripts": {
    "kumiki": "kumiki build widgets/counter.kumiki generated/counter --module",
    "dev": "npm run kumiki && next dev",
    "build": "npm run kumiki && next build"
  }
}
```

:::

An app needs a DOM to mount in, so a client component mounts it once it is on the page:

::: code-group

```tsx [app/counter.tsx]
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

:::

Any page can then render `<Counter />`. Render it more than once, and each one is an app of its own.

While `next dev` runs, `npm run kumiki` builds the app again after an edit, and reloading the page shows it.

The same module and component work with any other bundler.

## On a page with no build step {#on-a-page-no-tool-builds}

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

`defineKumikiElement` registers the app as a tag. It mounts the app where the tag is, turns attributes into slots, fires an event when a slot changes, and disposes the app with the element.

```ts
import { defineKumikiElement } from "@kumikijs/runtime";
import { createApp } from "./widgets/counter.kumiki";

defineKumikiElement("my-counter", createApp, {
  attributeSlots: { value: { slot: "count" } },
  slotEvents: { count: "count-change" },
});
```

In the template of a Vue component, it is then a field like any other:

```html
<my-counter :value="count" @count-change="count = $event.detail" />
```

[Custom elements](../spec/runtime/embedding.md#element) shows the same in React, Svelte and plain HTML.
