# 10.3 Rendering on a Server {#ssr}

An app can be turned into HTML on a server, so that the page shows its contents before the script has loaded. The browser then **hydrates** the page: it starts the app over that HTML, from the values the server computed.

| Step | Where | Function of `@kumikijs/runtime` |
|---|---|---|
| 1. Run the `init` of the app and the `route.enter` of the page, and make the HTML | the server | [`renderToString`](#render) |
| 2. Send the HTML and the [snapshot](#snapshot) | the server | |
| 3. Start the app over the HTML | the browser | [`hydrate`](#hydrate) |

The app comes from a module that [`kumiki build --module`](./build.md#module) writes or the [Vite plugin](./vite.md) compiles.

```js
// The server
import { renderToString, routing } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki";

const { html, head, lang, snapshot } = await renderToString(createApp(), {
  route: "/todos/42",
  routing,
  origin: "https://example.com",
});
const state = JSON.stringify(snapshot).replaceAll("<", "\\u003c");
// Write lang into <html lang="…">, head into <head>, html into <div id="root">,
// and state into <script type="application/json" id="state">
```

```js
// The browser
import { hydrate } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki";

const snapshot = JSON.parse(document.getElementById("state").textContent);
hydrate(createApp(), document.getElementById("root"), { snapshot, bootstrapEpisode: snapshot.bootstrap });
```

::: warning
Escape what goes into the page. `html` and `head` are HTML already, `title` is plain text, and the values in the snapshot may come from a visitor. Without `replaceAll("<", "\\u003c")`, a text that holds `</script>` can run a script.
:::

## 10.3.1 `renderToString` {#render}

`renderToString(app, options)` returns a `Promise` of these values.

| Value | Type | Contents |
|---|---|---|
| `html` | `string` | The elements of the page, with a `<style>` for them at the start |
| `head` | `string` | The tags for the `<head>`: the title, and the [description, the image and the address](../stdlib/elements.md#page) of the page shown |
| `lang`, `dir` | `string \| undefined` | The [language and the direction](../language/app.md#meta) for the `<html>` |
| `title` | `string \| undefined` | The title alone, as text: the `title` of the [`page`](../stdlib/elements.md#page) shown, or of the [`meta`](../language/app.md#meta) of the app |
| `snapshot` | object | [What the browser needs](#snapshot) |
| `bootstrapEpisode` | object | The same as `snapshot.bootstrap` |

| Option | Type | Meaning |
|---|---|---|
| `route` | `string` | The URL path that was requested, with its query. `"/"` when left out |
| `routing` | `routing` of `@kumikijs/runtime` | Needed for an app whose `routes` have a `:name`, a `*` or children |
| `base` | `string` | The [base path](./build.md#base) |
| `origin` | `string` | The server that gets an HTTP request whose URL names none, such as `"https://example.com"` |
| `providers` | object | [Implementations of capabilities](../stdlib/capabilities.md#providers) |
| `slots` | `{[slot]: value}` | [The values to start with](./embedding.md#slots). The snapshot takes them to the browser |
| `nonce` | `string` | The nonce of the [Content-Security-Policy](./build.md#csp), for the `<style>`. The HTML then has no `style` attribute |
| `styleHost` | `string` | The selector of the element that gets the background and the font of the theme. `"body"` when left out. For an app shown with [`document: false`](./embedding.md#document), it is the selector of `target` |
| `onEpisode` | function | Receives each complete [episode](./episodes.md) of the rendering, for a log on the server |

- Make the app with `createApp()` for each request. Requests that share one app see each other's values.
- A [redirect](../routing/routes.md#redirects) is followed, and the page it leads to is rendered.
- To make a static site, call `renderToString` once for each path and store the results.

## 10.3.2 What Runs on the Server {#server}

| Part of the program | On the server |
|---|---|
| The effects in [`init`](../language/app.md#init), and the reducers on their results | run. The page is made when all results are there |
| The reducers on the [`route.enter`](../routing/events.md) of the page, after the effects in `init` have started, and the reducers on their results | run. The page is made when all results are there |
| An effect with a capability other than those of an [HTTP request](../http/requests.md), without an implementation in `providers`, and the [standard effects](../stdlib/effects.md) | left to the browser, which runs it as it hydrates |
| An effect whose `out` is a [`Stream`](../http/streams.md) | left to the browser |
| A `reducer` on `route.enter` that changes a [`volatile`](../language/slots.md#modifiers) `slot`, and those after it | left to the browser |
| An effect with a `reducer` that puts its `.ok` in a `volatile` `slot` | left to the browser |
| An effect whose failure makes a `reducer` change a `volatile` `slot` | left to the browser, which runs it again |
| An HTTP request that fails with a status whose [`effect` renews the sign-in](../http/configuration.md#renew) | left to the browser, which sends it again |
| [`app.start`](../lifecycle/events.md#app), [`timer`](../lifecycle/events.md#timer), [`tile.mount`](../lifecycle/events.md#tile) | run only in the browser |

- A `reducer` on `route.enter` reads the `slot` definitions without what `app.start` writes into them.
- A move to another route, with `navigate` or `navigate-replace`, is left to the browser. The reducers on `route.enter` that come after it do not run.
- An HTTP request needs the name of a server: in its URL, in [`base-url`](../http/configuration.md#base-url) or in `origin`. Without one it fails with `.err`.
- A request from the server has no cookie of the visitor. To send one, give an implementation in `providers`, made for each request.
- The page does not get the value of a `volatile` `slot`, so only the browser can fill one.
- A request that is left to the browser is [running](../language/effects.md#running) in the page that the server makes.
- Each value given to an effect that is left to the browser is sent to the page. When no `reducer` reads a part of it, it is the warning [W0231](../errors/effects.md#w0231).

## 10.3.3 The Snapshot {#snapshot}

The snapshot is JSON that carries the state of the server to the browser.

| Field | Contents |
|---|---|
| `kumiki` | The version of the format, `2` |
| `route` | The path that was rendered |
| `slots` | The values of the `slot` definitions, without the [`volatile`](../language/slots.md#modifiers) ones |
| `bootstrap` | The [episode](./episodes.md) of `init` and of the rendering, without the values that effects were given and returned |
| `entered` | A list of the episodes of `route.enter`, one for each `reducer`, in the same form |
| `renderedAt` | When the page was rendered, in milliseconds since 1970-01-01 UTC |

Everything in `slots` can be read by the visitor, even when no `tile` shows it. Make a `slot` with a secret `volatile`, or do not store the secret.

## 10.3.4 `hydrate` {#hydrate}

`hydrate(app, target, rendered, options)` starts the app in `target`, which holds the `html`. `rendered` is `{snapshot, bootstrapEpisode}`, and `options` and the result are those of [`mount`](./embedding.md#mount).

1. The `slot` definitions get the values of the snapshot.
2. The effects that the server left are executed.
3. `app.start` happens. `init` does not run again, and neither do the reducers on `route.enter` that ran on the server.
4. The HTML is replaced by the elements of the app.

- Text that the visitor typed, and choices made, before the app started are kept, and reach the `bind` and the reducers of the control. So is the focus.
- A click on a `button` before the app started does nothing.
- When the browser is at another URL than `route` of the snapshot, such as one with a `#`, all the reducers on `route.enter` run in the browser too.
- With a snapshot of another version, the app starts as with `mount`, including its `init`.

A page made by [`kumiki build`](./build.md) without `--module` hydrates when this is set before `app.js` loads.

```js
globalThis.__kumikiMount = {
  hydrate: true,
  ssrSnapshot: snapshot.slots,
  bootstrapEpisode: snapshot.bootstrap,
  enteredEpisodes: snapshot.entered,
};
```
