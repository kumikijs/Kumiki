# 10.7 Embedding an App {#embedding}

This section defines the functions with which the JavaScript of a page shows an app in a part of that page.

| Where they come from | What builds the page |
|---|---|
| `@kumikijs/runtime`, with the app imported by the [Vite plugin](./vite.md) | Vite |
| The module that [`kumiki build --module`](./build.md#module) writes | another tool, or none |

## 10.7.1 `mount` {#mount}

`mount(app, target, options)` starts an app and shows it in the element `target`.

```js
const { dispose } = mount(createApp(), document.querySelector("#counter"), { router: "memory" });
```

| Option | Type | Meaning |
|---|---|---|
| `providers` | object | [Implementations of capabilities](../stdlib/capabilities.md#providers) |
| `slots` | `{[slot]: value}` | [The values to start with](#slots), in place of the initial ones |
| `onSlots` | `{[slot]: function}` | [Receives the value](#slots) each time the app has changed the `slot` |
| `router` | `"history"` or `"memory"` | [Where the current path is kept](#router). `"history"` when left out |
| `initialPath` | `string` | The first path with `"memory"`. `"/"` when left out |
| `base` | `string` | The [base path](./build.md#base) |
| `document` | `boolean` | [Whether the page is the app's](#document) |
| `episodeLogger` | object | [Records the episodes](#episode-logger) |
| `onDiagnostic` | function | Receives the [diagnostics](#diagnostics) of the runtime |
| `onCaughtPanic` | function | Receives `{message, tile}` each time an [`error-boundary`](../lifecycle/errors.md#error-boundary) receives a panic |
| `nonce` | `string` | The nonce of the [Content-Security-Policy](./build.md#csp), for the `<style>` elements the app adds |
| `adoptStyles` | `boolean` | `true` adds the styles without a `<style>`, so that no [Content-Security-Policy](./build.md#csp) refuses them |
| `styleHost` | `HTMLElement` | The element that gets the background and the font of the theme |
| `styleRoot` | `Document` or `ShadowRoot` | Where the styles go. The one that `target` is in when left out |
| `tiles`, `tilePatchers` | object | Functions that draw and update an element in place of the runtime, by the name of the element. Their types are `TileRenderers` and `TilePatchers` |
| `served` | `boolean` | `true` when `target` already holds HTML that the app replaces. The app is added after it otherwise |

| Result | Meaning |
|---|---|
| `dispose()` | [Ends the app](#dispose) |
| `episodes()` | The array of episodes that `episodeLogger` holds |
| `getSlot(name)` | The value of a `slot` |
| `slots` | The values of all `slot` definitions |
| `setSlot(name, value)`, `setSlots(values)` | [Writes](#slots) one or several. `false` when one of them was not written |

A page that `kumiki build` writes without `--module` takes the same options, except for `slots` and `onSlots`, from `globalThis.__kumikiMount`, which has to be set before `app.js` loads.

### Data Between the Page and the App {#slots}

The page gives the app data through its `slot` definitions, and hears of a change there.

```js
const widget = mount(createApp(), target, {
  slots: { count: 3 },
  onSlots: {
    count: (value) => {
      total.textContent = value;
    },
  },
});

widget.setSlots({ count: 10 });
```

| | When it happens |
|---|---|
| `slots` | Before `init` and `app.start`, which see the values |
| `onSlots` | After the app has changed the `slot` and the page shows it. Not for what the page has written itself. The first time is after `mount` has returned |
| `setSlots` | At once. The app is drawn once for all of them |

- A value is read [by the type](../stdlib/capabilities.md#provider-types) of the `slot`, as an answer of a provider is. An `Option` takes `null`, and a union the name of a variant.
- A value of another type, one that does not meet the [condition](../language/types.md#refinement) of the type, and one for a `slot` that does not exist are not written. The console says so, except that `setSlot` and `setSlots` only return `false` for the condition.
- Writing the value that a `slot` already holds does nothing. What the user is typing stays when the page writes back what `onSlots` received.
- `onSlots` with the name `route` receives the [`route`](../routing/routes.md#route) after each move.
- With [`hydrate`](./ssr.md#hydrate), the values come from the server. Give them to [`renderToString`](./ssr.md#render).

### Where the Path Is Kept {#router}

| `router` | The current path |
|---|---|
| `"history"` | The URL of the browser. Moving between pages changes the address bar |
| `"memory"` | Kept in the app. Moving between pages does not change the address bar |

Use `"memory"` when the address bar belongs to the page around the app. It is also the one to use in an `<iframe>` with `sandbox`, where the URL cannot be changed.

### Whether the Page Is the App's {#document}

`document` says whether the app is the page or a part of it. When it is left out, it follows from where the app is shown.

| How the app is shown | `document` when left out |
|---|---|
| `mount` with `router: "history"` | `true` |
| `mount` with `router: "memory"`, or in a shadow root | `false` |
| `defineKumikiElement` | `false` |

| | `true` | `false` |
|---|---|---|
| The title, the description, the picture and the icon of [`meta`](../language/app.md#meta) and of a [`page`](../stdlib/elements.md#page) | Written in the `<head>` | Not written |
| `lang` and `dir` of `meta` | Written on `<html>`, where it has none | Written on `target`, where it has none |
| The background and the font of the theme | On `<body>` | On `target` |

- An app with `document: false` changes nothing outside `target`.
- [`dispose()`](#dispose) gives back what the app has changed, whichever it is.
- An app in an `<iframe>` with `router: "memory"` has the page of the `<iframe>` to itself. Give it `document: true`.

### One App in Several Places {#shared}

`mount` with the same app twice shows one app in two places. They share the `slot` definitions, and `init` and `app.start` run only the first time. The `slots` of the second `mount` are written as by `setSlots`. Use `createApp()` to show two separate apps.

## 10.7.2 `dispose` {#dispose}

`dispose()` removes the app from the page and ends it.

1. The reducers on [`app.stop`](../lifecycle/events.md#app-stop) run.
2. The elements of the app are removed from `target`.
3. The timers stop, and the running effects are cancelled. Their results do not arrive.
4. The `<head>`, `<html>` and `<body>` are again as they were before `mount`, except for what the page itself has changed since.

When one app is shown in several places, it ends as the last one is disposed.

## 10.7.3 `defineKumikiElement` {#element}

`defineKumikiElement(name, createApp, options)` makes an app usable as an HTML element ([custom element](https://developer.mozilla.org/docs/Web/API/Web_components/Using_custom_elements)).

```js
defineKumikiElement("my-widget", createApp, {
  attributeSlots: { value: { slot: "value" } },
  slotEvents: { value: "value-change" },
  events: { "telemetry.track": "track" },
});
```

The element is written in HTML like any other.

```html
<my-widget value="tea"></my-widget>
```

| Option | Type | Meaning |
|---|---|---|
| `attributeSlots` | `{[attribute]: {slot, parse?}}` | [Writes the value of an attribute](#attributes) to a `slot`, at the start and on each change |
| `slotEvents` | `{[slot]: event}` | [Raises an event](#events) each time the app has changed the `slot`. `detail` is the value |
| `events` | `{[capability]: event}`, or an array of capabilities | [Raises an event](#events) for each effect on one of these capabilities. `detail` is the request |
| `shadow` | `boolean` | `true` shows the app in a shadow root, so that the CSS of the page and that of the app do not affect each other |
| `providers`, `router`, `initialPath`, `base`, `document`, `nonce`, `adoptStyles` | | The same as for [`mount`](#mount) |

The element has these members, for the JavaScript of the page.

| Member | Meaning |
|---|---|
| `getSlot(name)`, `slots` | The same as what [`mount`](#mount) returns. Without a value while the element is not on the page |
| `setSlot(name, value)`, `setSlots(values)` | The same as what [`mount`](#mount) returns |

- The app starts as the element is added to the page, and ends as it is removed. Moving the element in the page does not end it.
- A value written with `setSlot` while the element is not on the page is used once it is. It comes before that of an attribute.
- With `createApp`, each element has an app of its own. With the `default` of the module, they all show one app.

### Attributes {#attributes}

The text of an attribute becomes a value of the type of the `slot`.

| The attribute | The value of the `slot` |
|---|---|
| has a `parse` | What `parse` returns for the text |
| has a text that the type takes, such as a `Text`, the name of a variant, or a `Time` in ISO 8601 | The text |
| has another text | What the text is in JSON, such as `7`, `false` or `[1, 2]` |
| is empty, for a `Bool` | `true` |
| is removed | The initial value of the `slot` |

A value that the `slot` does not take, and a `NaN`, are not written. The `slot` keeps its value, and the console names the attribute and the `slot`.

### Events {#events}

An event of the element is a `CustomEvent` that bubbles. The page listens to it as to any other.

::: code-group

```html [HTML]
<my-widget value="tea"></my-widget>
<script type="module">
  const widget = document.querySelector("my-widget");
  widget.addEventListener("value-change", (event) => console.log(event.detail));
  widget.addEventListener("track", (event) => console.log(event.detail));
</script>
```

```vue [Vue]
<my-widget :value="value" @value-change="value = $event.detail" @track="onTrack($event.detail)" />
```

```jsx [React 19]
<my-widget
  value={value}
  onvalue-change={(event) => setValue(event.detail)}
  ontrack={(event) => onTrack(event.detail)}
/>
```

```svelte [Svelte 5]
<my-widget
  {value}
  onvalue-change={(event) => (value = event.detail)}
  ontrack={(event) => onTrack(event.detail)}
></my-widget>
```

:::

- An array of capabilities gives each event the name of its capability. Vue, React and Svelte cannot listen in this way to a name with a `.` in it, so give the event another name.
- The events of the HTML elements in the app, such as `change` and `input`, reach the element too. Choose a name that none of them has.
- A capability or a `slot` that the app does not have, and a name that two events have, are reported on the console when the element is defined.

## 10.7.4 Several Apps on a Page {#several}

- The [`theme`](../style/theme.md) and the [`motion`](../style/motion.md) definitions of an app apply only to that app.
- When several apps have [`document: true`](#document), the background and the font of the page are those of the first one shown. Each later one applies its own to `target`. The title is that of the last one.

## 10.7.5 Recording Episodes {#episode-logger}

`createEpisodeLogger(options)` of `@kumikijs/runtime` makes an object that records the [episodes](./episodes.md) of an app.

```js
import { createEpisodeLogger, mount } from "@kumikijs/runtime";

const episodeLogger = createEpisodeLogger({
  onEpisode: (episode) => navigator.sendBeacon("/episodes", JSON.stringify(episode)),
});

mount(createApp(), target, { episodeLogger });
```

| Option | Type | When left out | Meaning |
|---|---|---|---|
| `onEpisode` | function | | Receives each episode once, in the order their events happened |
| `onCommit` | function | | Receives each episode as soon as it ends. Typing into one field is given again for each change |
| `memoryMax` | `number` | `100` | How many episodes `episodes()` holds |
| `localStorage` | `boolean` | `false` | Keep the latest ones in `localStorage` too |
| `localStorageMax` | `number` | `20` | How many to keep there |
| `localStorageBytes` | `number` | `5242880` | The most bytes to keep there |
| `localStorageKey` | `string` | `"kumiki.episodes"` | The key to keep them under |

## 10.7.6 Diagnostics {#diagnostics}

`onDiagnostic` receives what the runtime found to be wasteful or without effect. `kumiki dev` writes them to the console, and [`kumiki smoke`](../testing/smoke.md) and [`kumiki run`](../testing/scenarios.md#run) print them.

| `kind` | What was found |
|---|---|
| `reconcile-fallback` | An element was built anew, where it could have been [changed](./rendering.md#update). `reason` says why |
| `never-equal-prop` | An element drawn by `tiles` gets a value that differs on every update, such as a new function |
| `unmatchable-cancel` | [`cancel`](../language/effects.md#cancel) was given an id that no effect can have |
| `capability-without-provider` | An effect was emitted on a capability that has [no implementation](../stdlib/capabilities.md#providers) |
