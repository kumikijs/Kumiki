# 10.3 Rendering on a Server {#ssr}

An app can be turned into HTML on a server, so that the page shows its contents before the script has loaded. The browser then **hydrates** the page: it starts the app over that HTML, from the values the server computed.

| Step | Where | Function of `@kumikijs/runtime` |
|---|---|---|
| 1. Compute the `init` of the app and make the HTML | the server | [`renderToString`](#render) |
| 2. Send the HTML and the [snapshot](#snapshot) | the server | |
| 3. Start the app over the HTML | the browser | [`hydrate`](#hydrate) |

The app comes from a module that [`kumiki build --module`](./build.md#module) writes or the [Vite plugin](./vite.md) compiles.

```js
// The server
import { renderToString, routing } from "@kumikijs/runtime";
import { createApp } from "./app.kumiki";

const { html, title, snapshot } = await renderToString(createApp(), { route: "/todos/42", routing });
const state = JSON.stringify(snapshot).replaceAll("<", "\\u003c");
// Write html into <div id="root">, title into <title>,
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
Escape what goes into the page. `title` is plain text, and the values in the snapshot may come from a visitor. Without `replaceAll("<", "\\u003c")`, a text that holds `</script>` can run a script.
:::

## 10.3.1 `renderToString` {#render}

`renderToString(app, options)` returns a `Promise` of these values.

| Value | Type | Contents |
|---|---|---|
| `html` | `string` | The elements of the page, with a `<style>` for them at the start |
| `title` | `string \| undefined` | The `title` of the [`page`](../stdlib/elements.md#page) shown, or of the [`meta`](../language/app.md#meta) of the app |
| `snapshot` | object | [What the browser needs](#snapshot) |
| `bootstrapEpisode` | object | The same as `snapshot.bootstrap` |

| Option | Type | Meaning |
|---|---|---|
| `route` | `string` | The URL path that was requested, with its query. `"/"` when left out |
| `routing` | `routing` of `@kumikijs/runtime` | Needed for an app whose `routes` have a `:name`, a `*` or children |
| `base` | `string` | The [base path](./build.md#base) |
| `providers` | object | [Implementations of capabilities](../stdlib/capabilities.md#providers) |
| `nonce` | `string` | The nonce of the Content-Security-Policy, for the `<style>` |
| `styleHost` | `string` | The selector of the element that gets the background and the font of the theme. `"body"` when left out |
| `onEpisode` | function | Receives the complete [episode](./episodes.md) of the rendering, for a log on the server |

- Make the app with `createApp()` for each request. Requests that share one app see each other's values.
- A [redirect](../routing/routes.md#redirects) is followed, and the page it leads to is rendered.
- To make a static site, call `renderToString` once for each path and store the results.

## 10.3.2 What Runs on the Server {#server}

| Part of the program | On the server |
|---|---|
| The effects in [`init`](../language/app.md#init), and the reducers on their results | run. The page is made when all results are there |
| [Standard effects](../stdlib/effects.md), and effects with the capabilities `nav.*`, `log.write`, `notification.show`, `clipboard.write` and `geo.read` | left to the browser, which runs them as it hydrates |
| An HTTP request that fails with a status whose [`effect` renews the sign-in](../http/configuration.md#renew) | left to the browser, which sends it again |
| [`app.start`](../lifecycle/events.md#app), [`route.enter`](../routing/events.md), [`timer`](../lifecycle/events.md#timer), [`tile.mount`](../lifecycle/events.md#tile) | run only in the browser |

- An effect that needs the browser, such as one on `storage.read`, fails with `.err` on the server. Emit it from `app.start` instead, or give an implementation in `providers`.
- An HTTP request needs a URL with a server name. Set [`base-url`](../http/configuration.md#base-url).
- Each value given to an effect that is left to the browser is sent to the page. When no `reducer` reads a part of it, it is the warning [W0231](../errors/effects.md#w0231).

## 10.3.3 The Snapshot {#snapshot}

The snapshot is JSON that carries the state of the server to the browser.

| Field | Contents |
|---|---|
| `kumiki` | The version of the format, `1` |
| `route` | The path that was rendered |
| `slots` | The values of the `slot` definitions, without the [`volatile`](../language/slots.md#modifiers) ones |
| `bootstrap` | The [episode](./episodes.md) of the rendering, without the values that effects were given and returned |
| `renderedAt` | When the page was rendered, in milliseconds since 1970-01-01 UTC |

Everything in `slots` can be read by the visitor, even when no `tile` shows it. Make a `slot` with a secret `volatile`, or do not store the secret.

## 10.3.4 `hydrate` {#hydrate}

`hydrate(app, target, rendered, options)` starts the app in `target`, which holds the `html`. `rendered` is `{snapshot, bootstrapEpisode}`, and `options` and the result are those of [`mount`](./embedding.md#mount).

1. The `slot` definitions get the values of the snapshot.
2. The effects that the server left are executed.
3. `app.start` and the `route.enter` of the page happen. `init` does not run again.
4. The HTML is replaced by the elements of the app.

- Text that the visitor typed, and choices made, before the app started are kept, and reach the `bind` and the reducers of the control. So is the focus.
- A click on a `button` before the app started does nothing.
- With a snapshot of another version, the app starts as with `mount`, including its `init`.

A page made by [`kumiki build`](./build.md) without `--module` hydrates when this is set before `app.js` loads.

```js
globalThis.__kumikiMount = {
  hydrate: true,
  ssrSnapshot: snapshot.slots,
  bootstrapEpisode: snapshot.bootstrap,
};
```
