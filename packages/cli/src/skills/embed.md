---
name: embed
description: Put a Kumiki app into a page another tool builds: the Vite plugin that makes a .kumiki file an import, `kumiki build --module` for Next.js and every other host, `mount` and `createApp`, a React wrapper, and `defineKumikiElement` for a custom element. Read when a .kumiki app has to appear inside an existing Vite, Next.js, React, Vue or Svelte project, or beside other content on a page.
---

# Embedding a Kumiki app in a host page

`kumiki build` and `kumiki dev` make a page that is the app and nothing else. To show an app inside
a page something else builds, compile it as a module of that project and mount it where it goes.

The app is still verified on its own, before and after: `kumiki check` and `kumiki smoke` on the
`.kumiki` file, and its scenario (`kumiki skills get iterate`). The host's build passing says
nothing about whether the app works.

## Make `.kumiki` an import

The plugin is for a project Vite builds. For Next.js, or a page no tool builds, read "A host Vite
does not build" first.

```sh
npm i @kumikijs/runtime      # `mount` and `defineKumikiElement` come from here
npm i -D @kumikijs/vite
```

```ts
// vite.config.ts — beside the project's other plugins
import { kumiki } from "@kumikijs/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [kumiki()] });
```

For TypeScript, name the plugin's types once, in `tsconfig.json`'s `"types"` or in a `.d.ts` the
project includes:

```ts
/// <reference types="@kumikijs/vite/client" />
```

A `.kumiki` file, or a program directory, is then a module. Nothing mounts by itself:

```ts
import { mount } from "@kumikijs/runtime";
import App, { createApp } from "./widgets/counter.kumiki";

const target = document.querySelector<HTMLElement>("#counter");
if (target) {
  const handle = mount(createApp(), target, { router: "memory" });
  // …and when the host takes the element away: handle.dispose()
}
```

- **`createApp()` is an app of its own; the default export is one app.** Mount `App` in two places
  and both show the same slots. Use `createApp()` unless sharing the state is the point.
- **`router: "memory"` keeps the app off the page's URL.** Without it, an app with more than one
  page matches the host page's path, and its links change the host's URL. Leave it out only when
  the app is meant to own the address bar.
- **With it, the page stays the host's.** The app writes no title, description or icon, and its
  theme paints the element it is mounted in, not `<body>`. `document: true` gives it the page, as in
  an `<iframe>` of its own; `document: false` keeps the page from an app on the history router.
- **Dispose what you mount.** `dispose` stops the app's timers, effects and listeners. A host that
  removes the element without it leaves them running.

## In a React component

```tsx
import { mount } from "@kumikijs/runtime";
import { useEffect, useRef } from "react";
import { createApp } from "../widgets/counter.kumiki";

export function Counter() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const handle = mount(createApp(), host.current, { router: "memory" });
    return () => handle.dispose();
  }, []);
  return <div ref={host} />;
}
```

The cleanup matters in development too: `StrictMode` runs the effect twice, and the first mount has
to be disposed before the second. Any framework with a "mounted" and an "unmounted" hook takes the
same two calls.

## As a custom element

One registration, and the tag works in any markup: plain HTML, a template of any framework, or
content a CMS renders. The app mounts when the element connects, goes on while the host moves the
element, and is disposed once the element stays out of the page.

```ts
import { defineKumikiElement } from "@kumikijs/runtime";
import { createApp } from "./widgets/counter.kumiki";

defineKumikiElement("cart-counter", createApp, {
  attributeSlots: { "data-count": { slot: "count" } },
  slotEvents: { count: "count-change" },
  router: "memory",
  shadow: true,
});
```

```html
<cart-counter data-count="3"></cart-counter>
```

- Pass `createApp`, the factory, so each element has its own state. The default export makes
  every element of the tag a view of one app.
- `attributeSlots` writes an attribute into a slot, on connect and on each change, as the slot's
  type: `"7"` is `7` to an `Int`, an empty one is `true` to a `Bool`, and anything larger is JSON.
  `parse` converts the text another way. A removed attribute puts the slot's initial value back.
- `slotEvents` has the element fire a `CustomEvent` each time the app changes a slot, with the value
  as its `detail`. With the attribute of the same slot, the element is a controlled field. In Vue it
  is `@count-change="count = $event.detail"`, and in React 19 and Svelte 5
  `oncount-change={(e) => setCount(e.detail)}`. Name no event after one the browser has, such as
  `change`: those of the controls in the app reach the element too.
- From script, the element has the `setSlot`, `setSlots`, `getSlot` and `slots` of a handle, below.
- `shadow: true` renders into a shadow root, so the host page's CSS and the app's do not reach each
  other. Without it the app renders into the element's own children and the page's CSS applies.
- Under a `Content-Security-Policy` with no `'unsafe-inline'` for styles, `shadow: true` needs
  nothing. Without it, pass `adoptStyles: true`, here or to `mount`, and have the page name its own
  cascade layers after the app's: `@layer kumiki, base, components;`. A page that `renderToString`
  makes takes a `nonce`.
- An app beside other content leaves that content alone: the runtime's reset is for the app's tiles.
  Only where the app is all a page shows does the `<body>` lose its margin and get a font. A `page`
  tile has a padding of 24px; `page(…) {pad: 0}` has none.
- The theme's `bg`, `fg` and font are on the element, and the page's title stays the host's, unless
  `document: true` is among the options. Several apps on a page each keep their own themes and
  motions.
- In TSX the tag needs a declaration in the host's JSX types, as any custom element does.

## The app and the host talking

- **Data, both ways**: `slots` and `onSlots` in `mount`'s options, and `setSlots` on the handle it
  returns. No capability is needed for it.

  ```ts
  const handle = mount(createApp(), target, {
    router: "memory",
    slots: { count: 3 },
    onSlots: { count: (value) => setCount(value as number) },
  });
  handle.setSlots({ count: 10 });
  ```

  The app starts from `slots`, before its `init`. `onSlots` hears what the app changes and not what
  the host writes. A value is read by the slot's type: an `Option` takes `null` or the value itself,
  a union its name. One of another type, one that the refinement refuses and one for a name that is
  no slot are not written: the console says why, and `setSlot` and `setSlots` answer `false`.
- **What the host does for the app**: an effect on a capability the host implements, given as `providers` in
  `mount`'s options or in `defineKumikiElement`'s. Where `kumiki build` makes the page, there is no
  host to write: the same object is the default export of `kumiki.providers.ts` beside the program,
  which `build`, `dev` and `smoke` read (`kumiki spec stdlib/capabilities#providers-file`).

  ```ts
  providers: {
    "payments.charge": async (input) => {
      const receipt = await charge(input);
      return { kind: "ok", value: { id: receipt.id } };
    },
  }
  ```

  A provider answers `{ kind: "ok", value }` or `{ kind: "err", value }`, and the effect resolves
  as that; anything else it returns, or throws, is an err. The `value` is read by the type in the
  effect's `out=`: an `Option` takes `null` or the value itself, a union its name, and a value of
  another type is an err that names the place. `kumiki({ types: true })` in the Vite
  configuration writes `app.kumiki.gen.ts` beside the program, and its `KumikiProviders` types
  these providers by the program's effects. On an element,
  `events: {"telemetry.track": "track"}` fires a `CustomEvent` of the name `track` instead, with the
  effect's input as its `detail`, and the effect is ok. The capability is registered in
  `kumiki.caps.json` first: `kumiki spec stdlib/capabilities` and `kumiki spec runtime/embedding`.
  What the host hears of by itself reaches the app through a provider that answers many times: the
  effect declares `out=Stream(T, E)`, the provider calls its fourth argument with each value, as in
  `(input, caps, signal, item) => new Promise(() => signal.addEventListener("abort", store.subscribe(item)))`,
  and a reducer on `follow.item($value, _)` takes it.
  A standard capability the runtime has nothing behind, such as `clipboard.read` or
  `crypto.random`, works the same way: `check` reports W0230 until the manifest lists it, and every
  call fails until the host gives the provider. Saving a file needs none of this: `file.save` is
  the runtime's own.

## A host Vite does not build

Next.js, another bundler, or a page no tool builds imports what the CLI writes:

```sh
kumiki build widgets/counter.kumiki generated/counter --module
```

`generated/counter/app.js` is a module that mounts nothing by itself, `app.d.ts` beside it has its
types, and `runtime/` the parts of the runtime the app uses. It exports what the sections above
import from two places: `createApp` and the default export, and `mount`, `hydrate` and
`defineKumikiElement`. No package has to be installed for it, and no plugin or loader configured. A
`package.json` beside them says that they are ES modules; one that is already in the directory is left
as it is, and then has to say `"type": "module"` itself.

```ts
import { createApp, mount } from "../generated/counter/app.js";
```

- **In Next.js**, mount it from a client component: the React component above with `"use client"` as
  its first line and this import in place of its two. The server can import the module, and the app
  appears once the browser has mounted it.
- **Nothing builds it again by itself.** Put the command in a script of the host's `package.json`
  that `dev` and `build` run first: `"build": "npm run kumiki && next build"`. After an edit of the
  `.kumiki` file, run it again and reload the page.
- **In plain HTML**, a `<script type="module">` imports it by its URL. Add `--bundle` for one file.
- To show the app as a page of its own instead, leave out `--module`, serve the directory, and link
  to it or frame it. `kumiki build --help` lists `--base`, for a page served under a path.
