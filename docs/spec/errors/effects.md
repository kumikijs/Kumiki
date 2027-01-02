# 11.6 `effect` and Capabilities {#effects}

Errors about [`effect`](../language/effects.md) definitions and [capabilities](../stdlib/capabilities.md).

## E0104 `undef-effect` `init-not-effect-call` {#e0104}

| Kind | Cause |
|---|---|
| `undef-effect` | An `effect` of this name does not exist. The name is written in `emit`, in `on=name.ok`, or in the `mocks` of a test. Also: `name.refetch` of an `effect` without [`policy=share`](../language/effects.md#share) |
| `init-not-effect-call` | An entry of [`init`](../language/app.md#init) is not a call to an `effect` |

```kumiki invalid E0104
tile SaveBtn = button(text="Save")

reducer save on=ui.click(SaveBtn) do= emit persist()
```

**Fix**: Correct the spelling, or define the `effect`. In `init`, write the call: `init=[load()]`. The effects that exist without a definition are in [Standard effects](../stdlib/effects.md).

## E0233 `policy-key-type` {#e0233}

The key of [`latest-per-key`](../language/effects.md#policy) or [`share`](../language/effects.md#share) has a type that cannot tell requests apart: a `Float`, a `File`, a `Decoder`, or a type that contains one of them. A `Set` and the keys of a `Map` may be of any type.

```kumiki invalid E0233
effect quote cap=http.get in=Float out=Result(Text, HttpError)
             policy=latest-per-key($1)
             map-request={url: "/api/quote", query: {"price": $1.show}, decode: Decoder.Text}
```

**Fix**: Use a `Text` or an `Int` that stands for the request, such as `latest-per-key($1.show)`. A `share` without an expression has the value of `in` as its key: write one.

## E0234 `reserved-effect-name` {#e0234}

An `effect` has the name of a [standard effect](../stdlib/effects.md).

```kumiki invalid E0234
effect log cap=http.post in=Text out=Result(Unit, HttpError)
           map-request={url: "/api/log", body: Json($1), decode: Decoder.None}
```

**Fix**: Choose another name.

## E0250 `undecided-json` {#e0250}

A value in the [body of a request](../http/requests.md#body) can belong to two unions that JSON writes differently.

```kumiki invalid E0250
type Level = None | Rough

effect save cap=http.post in=Unit out=Result(Unit, HttpError)
            map-request={url: "/api/level", body: Json({level: None}), decode: Decoder.None}
```

**Fix**: Take the value from something with a declared type: the `in` of the effect, or a `fn` with a result type.

## E0301 `missing-capability` {#e0301}

An effect is used whose capability is not in the [`caps`](../language/app.md#caps) of the `app`.

```kumiki invalid E0301
tile HiBtn = button(text="Hi")
tile Home  = page(HiBtn)

reducer greet on=ui.click(HiBtn) do= emit toast({kind: "info", text: "Hi"})

app Greeter
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

**Fix**: Add the capability that the message names: `caps = [notification.show]`.

## E0302 `unknown-capability` {#e0302}

A name in `caps`, or the `cap` of an `effect`, is neither a [standard capability](../stdlib/capabilities.md#standard) nor one that is registered in `kumiki.caps.json`.

```kumiki invalid E0302
effect save cap=storage.wite in=Text out=Result(Unit, Text)
            map-request={key: "note", value: $1}
```

**Fix**: Correct the spelling to the name that the message suggests, or [register the capability](../stdlib/capabilities.md#custom).

## W0225 `manifest-outside-project` {#w0225}

`caps` names a capability that is registered only in a `kumiki.caps.json` outside any project. There is no `package.json` next to it or above it, so the file also applies to unrelated programs.

**Fix**: Put a [`kumiki.caps.json`](../stdlib/capabilities.md#custom) next to the program, or a `package.json` next to the one that was found.

## E0303 `invalid-cancel-target` {#e0303}

An effect on `http.cancel` has a wrong form. It is `in=EffectId out=Unit`, without `policy`, `retry` and `map-request`.

```kumiki invalid E0303
effect cancel cap=http.cancel in=Text out=Unit
```

**Fix**: Write `effect cancel cap=http.cancel in=EffectId out=Unit`. See [Cancelling a request](../language/effects.md#cancel).

## E0306 `err-type-not-text` {#e0306}

An effect on `storage.*`, `session.*` or `indexed.*` has an error type other than `Text`.

```kumiki invalid E0306
effect save cap=storage.write in=Int out=Result(Unit, HttpError)
            map-request={key: "count", value: $1}
```

**Fix**: Write `out=Result(Unit, Text)`, or `out=Stream(T, Text)` on `storage.watch`. The error is a message.

## E0307 `err-type-not-http-error` {#e0307}

An effect that sends an HTTP request has an error type other than `HttpError`.

```kumiki invalid E0307
effect load cap=http.get in=Unit out=Result(Text, Text)
            map-request={url: "/api/note", decode: Decoder.Text}
```

**Fix**: Write `out=Result(Text, HttpError)`, or `out=Stream(Text, HttpError)` for [parts as they arrive](../http/streams.md#response). [`HttpError`](../http/requests.md#http-error) has `status`, `message`, `body` and `headers`.

## E0308 `not-a-storage-write` {#e0308}

The request of an effect on `storage.write` or `session.write` has none of the [forms it takes](../http/storage.md#requests).

```kumiki invalid E0308
effect save cap=storage.write in=Int out=Result(Unit, Text)
```

**Fix**: | To | Write |
|---|---|
| store a value | `map-request={key: "count", value: $1}` |
| remove a value | `map-request={key: "count"}` |
| remove all | `in=Unit`, without a `map-request` |

## E0309 `incomplete-request` {#e0309}

The request of an effect lacks a field that its capability needs, such as the `url` of an HTTP request or the `key` of `storage.read`.

```kumiki invalid E0309
effect load cap=storage.read in=Text out=Result(Option(Text), Text)
```

**Fix**: Write the field in `map-request`: `{key: $1}`. [Capabilities](../stdlib/capabilities.md) lists the fields of each.

## E0310 `wrong-answer-type` {#e0310}

The `out` of an effect is not the type that its capability gives.

- A [`Stream`](../http/streams.md#stream) is written on a capability that answers once, or a `Result` on `socket.connect` or `storage.watch`, which answer many times.
- The type of the value is another than this.

| Capability | Type of the value |
|---|---|
| `http.*`, `socket.connect` | that of the `decode` |
| `storage.read`, `storage.watch`, `session.read`, `indexed.read` with a `key` | an `Option` of that of the `decode` |
| `indexed.read` without a `key` | a `List` |
| those that write, send or show something | `Unit` |

```kumiki invalid E0310
effect load cap=http.get in=Unit out=Result(Int, HttpError)
            map-request={url: "/api/count", decode: Decoder.Text}
```

**Fix**: Make `out` and [`decode`](../http/requests.md#decode) agree: `decode: Decoder.Json(Int)`.

## E0311 `err-type-not-message` {#e0311}

An effect has an error type other than the one of its capability.

| Capability | Error type |
|---|---|
| `nav.push`, `nav.replace`, `clipboard.write`, `geo.read` | `{message: Text}` |
| `socket.connect`, `socket.send` | [`SocketError`](../http/streams.md#socket-error) |

```kumiki invalid E0311
effect copy cap=clipboard.write in=Text out=Result(Unit, Text)
```

**Fix**: Write `out=Result(Unit, {message: Text})`.

## W0229 `unhandled-read-failure` {#w0229}

An effect reads a stored value by its type, and no `reducer` takes its `.err`. A value stored by an older version of the app then looks as if there were none, and is lost with the next write.

```kumiki invalid W0229
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = []

effect load cap=storage.read in=Unit out=Result(Option(List(Todo)), Text)
            map-request={key: "todos", decode: Decoder.Json(List(Todo))}

reducer loaded on=load.ok($saved, _) do= todos := $saved.get-or([])
```

**Fix**: Add a `reducer` on `load.err($why, _)` that [keeps the app from writing](../http/storage.md#unreadable).

## W0236 `unchecked-answer` {#w0236}

A request of `http.*` or `socket.connect` has no [`decode`](../http/requests.md#decode). Whatever the server sends is then handed to `.ok`, or to `.item` of a `Stream`, as the type of `out=`, without a check.

```kumiki invalid W0236
type User = {id: Int, name: Text}

effect load cap=http.get in=Unit out=Result(User, HttpError)
            map-request={url: "/api/user"}
```

**Fix**: Add `decode: Decoder.Json(User)` to the request, as `kumiki fix app.kumiki W0236` does. An effect without a `map-request` takes the request from `emit`: put `decode: Decoder` in its `in=`, and the decoder in the value that is emitted.

The decoder of a `Bytes` is `Decoder.Bytes`. None reads a type that holds a `Bytes`, such as `{photo: Bytes}`, because JSON cannot hold one: declare in `out=` what the JSON has, such as a `Text`.

## W0241 `capital-in-header-name` {#w0241}

A [header of a response](../http/requests.md#response) is looked up under a name with a capital letter. The names are in small letters, so nothing is found.

```kumiki invalid W0241
slot wait : Text = ""

effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/note", decode: Decoder.Text}

reducer refused on=load.err($e, _) do= wait := $e.headers.get-or("Retry-After", "")
```

**Fix**: Write the name in small letters, `"retry-after"`, as `kumiki fix app.kumiki W0241` does.

## W0230 `capability-without-provider` {#w0230}

An effect is on a capability that has no implementation, so every use fails. It is a standard one that [needs an implementation](../stdlib/capabilities.md#standard), or one of `kumiki.caps.json` that [`kumiki.providers.ts`](../stdlib/capabilities.md#providers) does not have.

```kumiki invalid W0230
effect paste cap=clipboard.read in=Unit out=Result(Text, {message: Text})
```

**Fix**: Write an [implementation](../stdlib/capabilities.md#providers), and list the capability in [`kumiki.caps.json`](../stdlib/capabilities.md#custom). For `analytics.send`, the [`analytics`](../language/app.md#analytics) of the `app` is enough.

## W0245 `unregistered-provider` {#w0245}

[`kumiki.providers.ts`](../stdlib/capabilities.md#providers) has an implementation under a name that is no [standard capability](../stdlib/capabilities.md#standard) and is not registered in [`kumiki.caps.json`](../stdlib/capabilities.md#custom). No effect can use it.

```ts
export default {
  "payment.charge": charge, // payments.charge is registered
};
```

**Fix**: Write the name as it is registered, or register it in `kumiki.caps.json`.

## W0231 `unread-input-served` {#w0231}

An effect that [a server leaves to the browser](../runtime/ssr.md#server) is given a value that nothing reads. The value is sent to the page, where a visitor can see it.

```kumiki invalid W0231
type Account = {name: Text, token: Text}

effect load-me cap=http.get in=Unit out=Result(Account, HttpError)
               map-request={url: "/api/me", decode: Decoder.Json(Account)}
effect greet   cap=notification.show in=Account out=Unit
               map-request={kind: "info", text: "Hello, " + $1.name}

reducer loaded on=load-me.ok($me, _) do= emit greet($me)

tile Home = page(text("Welcome"))

app Site
    caps   = [http.get, notification.show]
    routes = {"/" -> Home}
    init   = [load-me()]
```

**Fix**: Give the effect only what it reads: `in=Text`, and `emit greet($me.name)`.
