# 2.9 Capabilities {#capabilities}

A capability is a kind of thing an app can do to the outside. Its name is written in the `cap=` of an [`effect`](../language/effects.md) and in [`caps`](../language/app.md#caps) of the `app`.

## 2.9.1 Standard Capabilities {#standard}

<!-- capabilities:start -->

| Capability | What it does | Defined in |
|---|---|---|
| `http.get` `http.post` `http.put` `http.patch` `http.delete` | Sends an HTTP request | [HTTP requests](../http/requests.md) |
| `http.cancel` | Cancels a request | [Cancelling a request](../language/effects.md#cancel) |
| `storage.read` `storage.write` | Reads and writes `localStorage` | [Storage](../http/storage.md) |
| `storage.watch` | Follows what other tabs write in `localStorage` | [Changes in another tab](../http/storage.md#watch) |
| `session.read` `session.write` | Reads and writes `sessionStorage` | [Storage](../http/storage.md) |
| `indexed.read` `indexed.write` `indexed.delete` | Reads and writes IndexedDB | [IndexedDB](../http/storage.md#indexed-db) |
| `socket.connect` `socket.send` | Opens a WebSocket, sends on it | [WebSocket](../http/streams.md#socket) |
| `nav.push` `nav.replace` `nav.back` | Moves to another page | [Other requests](#requests) |
| `notification.show` | Shows a notice | [Other requests](#requests) |
| `log.write` | Writes to the console | [Other requests](#requests) |
| `clipboard.write` | Writes to the clipboard | [Other requests](#requests) |
| `file.save` | Saves a text as a file | [Other requests](#requests) |
| `geo.read` | Reads where the device is | [Other requests](#requests) |
| `analytics.send` | Sends a measurement event | [`analytics`](../language/app.md#analytics) of the `app`. Without it, an implementation is needed |
| `clipboard.read` | Reads the clipboard | [needs an implementation](#providers) |
| `crypto.random` `crypto.hash` | Random numbers, hashes | [needs an implementation](#providers) |
| `media.camera` `media.microphone` | The camera, the microphone | [needs an implementation](#providers) |

<!-- capabilities:end -->

A capability that needs an implementation always fails until the page that shows the app [supplies one](#providers). An `effect` on it is the warning [W0230](../errors/effects.md#w0230).

## 2.9.2 Other Requests {#requests}

`nav.*`, `notification.show` and `log.write` are used by the [standard effects](./effects.md) too. Define an `effect` of your own on them to give it a `policy` or a `map-request`.

| Capability | Type of the [request](../language/effects.md#map-request) | Type of the result |
|---|---|---|
| `nav.push`, `nav.replace` | `{path: Text}`, and `params`, `query` and `external` too (as for [`navigate`](../routing/navigation.md#navigate)) | `Result(Unit, {message: Text})` |
| `nav.back` | `Unit` | `Unit` |
| `notification.show` | `{kind: Text, text: Text}`, and `duration: Option(Duration)` too (as for [`toast`](./effects.md#toast)) | `Unit` |
| `log.write` | anything | `Unit` |
| `clipboard.write` | `Text`, the text to copy | `Result(Unit, {message: Text})` |
| `file.save` | `{name: Text, text: Text}`, and `type: Text` too ([Saving a file](#file-save)) | `Unit` |
| `geo.read` | a record of the fields below, all of which may be left out | `Result({latitude: Float, longitude: Float, accuracy: Float}, {message: Text})` |

| Field of `geo.read` | Type | Meaning | When left out |
|---|---|---|---|
| `high-accuracy` | `Bool` | Find the exact position even if it takes longer | `false` |
| `timeout` | `Duration` | How long to wait before giving up | waits |
| `max-age` | `Duration` | How old a position that the browser remembers may be | no remembered position is used |

`accuracy` is how far off the position may be, in metres.

```kumiki fragment
slot place : Option({latitude: Float, longitude: Float, accuracy: Float}) = None
slot error : Text = ""

effect locate cap=geo.read
              in=Unit
              out=Result({latitude: Float, longitude: Float, accuracy: Float}, {message: Text})
              map-request={timeout: Duration.s(10)}

tile WhereBtn = button(text="Where am I?")

reducer ask    on=ui.click(WhereBtn)   do= emit locate()
reducer found  on=locate.ok($p, _)     do= place := Some($p)
reducer failed on=locate.err($e, _)    do= error := $e.message
```

When `clipboard.write` or `geo.read` fails, the `message` of the error is one of these.

| `message` | Meaning |
|---|---|
| `"permission denied"` | The user or the browser refused |
| `"unavailable"` | It cannot be used here, or the position is not known |
| `"timeout"` | The `timeout` of `geo.read` has passed |
| `"aborted"` | The request of `geo.read` was cancelled |
| anything else | The text of the error the browser gave |

Both work only on a page served over HTTPS or from `localhost`. A browser may refuse `clipboard.write` when nothing the user pressed led to it.

### Saving a File {#file-save}

`file.save` has the browser save a text as a file, as a link that downloads one does.

| Field of `file.save` | Type | Meaning |
|---|---|---|
| `name` | `Text` | The name of the file, such as `"expenses.csv"` |
| `text` | `Text` | What is in it. It is written as UTF-8 |
| `type` | `Text` | Its media type, such as `"text/csv"`. `"text/plain"` when left out |

```kumiki fragment
slot notes : List(Text) = []

effect export cap=file.save
              in=List(Text)
              out=Unit
              map-request={name: "notes.txt", text: $1.join("\n")}

tile ExportBtn = button(text="Export")

reducer save on=ui.click(ExportBtn) do= emit export(notes)
```

The `.ok` comes once the file is handed to the browser, which may still ask the user where to put it. Whether the user saved it is not known.

## 2.9.3 Capabilities of Your Own {#custom}

An operation that is not standard is registered as a capability of your own, in a `kumiki.caps.json` next to the file or the directory of the program.

```json
{
  "capabilities": [
    "telemetry.track",
    { "name": "payments.charge", "description": "Pays by card" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `capabilities` | yes | The capabilities to register, each a name or an object with a `name` and a `description` |
| `name` | yes | A name of the form `group.action`, in small letters |
| `description` | no | What it is |

- A registered name can be written in `caps` and in the `cap` of an `effect`. One that is not registered is [E0302](../errors/effects.md#e0302).
- When there is none next to the program, the directories above it are searched in turn, up to the one that holds a `package.json`. Only the first that is found is used.
- List a standard capability that needs an implementation here too, once it has one. W0230 then goes away.

## 2.9.4 Supplying an Implementation {#providers}

What a capability of your own does, and one that needs an implementation, is written in TypeScript, in a `kumiki.providers.ts` next to the program. Its default export has each implementation under the name of the capability.

```ts
import type { CapabilityProvider } from "@kumikijs/runtime";

const providers: Record<string, CapabilityProvider> = {
  "payments.charge": async (request) => {
    const response = await fetch("/charge", { method: "POST", body: JSON.stringify(request) });
    if (!response.ok) return { kind: "err", value: { message: "The payment failed" } };
    return { kind: "ok", value: await response.json() };
  },
};

export default providers;
```

[`kumiki build`](../runtime/build.md), [`kumiki dev`](../runtime/dev.md) and [`kumiki smoke`](../testing/smoke.md#effects) [read this file](#providers-file). A page of your own passes the implementations to the `providers` of [`mount`](../runtime/embedding.md#mount) itself.

```ts
mount(App, document.getElementById("root")!, { providers });
```

| Argument or result | Meaning |
|---|---|
| first argument | The request: the value of `map-request`, or of `in` |
| second argument | The capabilities of the app that was mounted |
| third argument | An `AbortSignal`, which aborts when the request is cancelled or replaced. An answer given after that is not used |
| fourth argument | A function that hands over one [item](../http/streams.md), for an effect whose `out` is a `Stream`. The result ends the stream |
| result | `{kind: "ok", value}` or `{kind: "err", value}`, or a `Promise` of one |

- The `.item`, `.ok` and `.err` events carry the value, [read by the type](#provider-types) the effect declares.
- The fourth argument may be called any number of times until the `Promise` of the result settles. An effect whose `out` is a `Result` fails when it is called.
- An exception becomes an `.err` of `{message: the text of the error}`, or of the text itself for an effect whose error is a `Text`. It is of a `Text` for `storage.*`, `session.*` and `indexed.*`, of a [`SocketError`](../http/streams.md#socket-error) with the code `0` for `socket.*`, or of an [`HttpError`](../http/requests.md#http-error) with the status `0` for `http.*`.
- A provider that answers many times may leave its `Promise` unsettled. The stream then goes on until its request is cancelled or the app stops.
- A standard capability in `providers` is used in place of the built-in one. One for `notification.show` replaces how a `toast` is shown, but not a `confirm`.

### The Type of an Answer {#provider-types}

The `value` of an answer, and an item, is read by the type in the `out` of the effect.

| Type | The form an app holds it in | Also read as it |
|---|---|---|
| `Int`, `Float`, `Text`, `Bool` | a number, a string, a boolean | — |
| `Unit` | `null` | anything, which is not used |
| a record | an object. Keys the type does not have are left out | — |
| `List` | an array | — |
| `Map` | an object | — |
| `Set` | an object whose keys are the members, each with `true` | — |
| `Option` | `{_tag: "None"}`, `{_tag: "Some", _0: 3}` | `null` or no key, and the value itself |
| a union | `{_tag: "Low"}`, `{_tag: "Due", _0: 3}` | its [JSON](../http/json.md#union): `"Low"` |
| `Time` | a number of milliseconds | a string in ISO 8601 |
| `Bytes` | a `Uint8Array` | — |

An answer that does not fit its type becomes an `.err` with a message that names the effect and the place.

```
the ok of effect "find" (shop.find) does not fit its out=: expected Int at [1].price, not [{"price":"12"}]
```

- The error is `{message}`, or the message itself when the error of the effect is a `Text`.
- When the error of the effect can hold neither, such as a union, none of its `reducer` definitions run. It is a [panic](../lifecycle/errors.md#panic) of the effect, which `app.error` receives and the console shows. The same holds for an exception.
- An item that does not fit ends the stream with the `.err`, and aborts the signal.
- An implementation that replaces a standard one is not read in this way.

### `kumiki.providers.ts` {#providers-file}

| Command | What it does with the file |
|---|---|
| `kumiki build` | Puts it, with all it imports, into the page. Not with [`--module`](../runtime/build.md#module), whose page calls `mount` |
| `kumiki dev` | Runs it in the page, which is loaded again when the file is saved |
| `kumiki smoke` | Runs it. The results in [`app.effects.json`](../testing/smoke.md#effects) come before it |
| `kumiki check` | Compares its names with `kumiki.caps.json`, without running it |

- An implementation under a name that is not registered is a warning ([W0245](../errors/effects.md#w0245)). So is an effect on a registered capability that has no implementation ([W0230](../errors/effects.md#w0230)).
- Only names written out in the exported object are compared. When some of it is made in another way, such as with `...others` or by a later assignment, nothing is said of a missing implementation.
- The name may be `kumiki.providers.js`. The directories above the program are searched as for [`kumiki.caps.json`](#custom), but a file outside any project is not used. Nor is one in a directory above the program where each user of the machine keeps files, such as `/tmp`.
- It may import packages and other files of TypeScript and JavaScript. One that brings a file of another kind into the page, such as a stylesheet, stops the build.
- The [`vite.config.ts` and the `.env`](https://vite.dev/guide/env-and-mode) next to the program hold for it: `import.meta.env.VITE_API_URL`.
- It runs in the browser, so a visitor can read all of it. Keep a secret, such as the key of an API, on a server.

### Answering Many Times {#provider-items}

An implementation passes on what the page hears of from elsewhere, such as its own store, by calling its fourth argument each time.

```kumiki fragment
type Cart = {items: Int, total: Int}

slot cart : Cart = {items: 0, total: 0}

effect follow-cart cap=shop.cart in=Unit out=Stream(Cart, {message: Text})

reducer changed on=follow-cart.item($cart, _) do= cart := $cart
```

```ts
const providers = {
  "shop.cart": (_request, _caps, signal, item) =>
    new Promise(() => {
      item(store.cart);
      const stop = store.subscribe(() => item(store.cart));
      signal.addEventListener("abort", stop);
    }),
};
```
