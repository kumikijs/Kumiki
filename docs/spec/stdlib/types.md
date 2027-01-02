# 2.1 Built-in Types {#types}

A built-in type can be used without defining it. To define types of your own, see [the `type` layer](../language/types.md).

## 2.1.1 Primitives {#primitives}

| Type | Value | How to write one |
|---|---|---|
| `Text` | Text | `"hello"` |
| `Int` | A whole number. Exact from -9007199254740991 to 9007199254740991 | `42`, `-7` |
| `Float` | A number with a fraction (64-bit floating point) | `3.14` |
| `Bool` | True or false | `true`, `false` |
| `Unit` | A single value, which stands for no value | `()` |
| `Time` | A point in time, in milliseconds | [`now`](./functions.md#now), [`Time.parse`](./values.md#time) |
| `Bytes` | A sequence of bytes | [`Bytes.from-text`](./values.md#bytes) and others |
| `File` | A file the user picked | the event of a [file input](../forms/controls.md#file) |
| `EffectId` | The request that an emitted `effect` started | the result of [`emit`](../language/effects.md#cancel), `EffectId.none` |

An `Int` can be written where a `Float` is expected, but not the other way round.

### `File` {#file}

A `File` has these fields. Its bytes cannot be read. To send it to a server, use [`Multipart`](../http/requests.md#body); to show it as an image, [`file-url`](./functions.md#file-url).

| Field | Type | Value |
|---|---|---|
| `name` | `Text` | The name of the file |
| `size` | `Int` | Its size in bytes |
| `type` | `Text` | Its MIME type, or `""` when it is not known |

### `EffectId` {#effect-id}

An `EffectId` stands for one request that was emitted. It is used for [cancelling a request](../language/effects.md#cancel).

- `EffectId.none` stands for no request. It serves as the initial value of a `slot`.
- It can only be compared with `==` and `!=`, kept in a `slot` and passed to an `effect`. Showing it as text or computing with it is [E0204](../errors/types.md#e0204).
- An effect with `policy=latest` or `skip-while-running` gives the same `EffectId` however often it is emitted, which stands for the request running now. One with `latest-per-key` or `share` gives the same one for the same key.

## 2.1.2 Types That Take Types {#generics}

| Type | Value | Example |
|---|---|---|
| `List(T)` | Values of `T` in order | `[1, 2, 3]` |
| `Map(K, V)` | Values of `V`, each under a key of `K` | `{"a": 1}` |
| `Set(T)` | Values of `T` without duplicates | `["a", "b"].to-set` |
| `Option(T)` | `Some(T)` or `None`, for a value that may be absent | `Some(3)`, `None` |
| `Result(T, E)` | `Ok(T)` or `Err(E)`, for a success or a failure | `Ok(3)`, `Err("failed")` |
| `Tuple(A, B, …)` | Two or more values together | `(1, "a")` |

Their methods are defined in [Collections](./collections.md).

`Stream(T, E)` is the type of no value. It is written in the `out` of an `effect` that [answers in parts](../http/streams.md), and nowhere else ([E0252](../errors/types.md#e0252)).

The key of a `Map` and the element of a `Set` cannot contain a `Decoder` ([E0204](../errors/types.md#e0204)).

## 2.1.3 Types for a Purpose {#domain}

The standard library defines these types.

| Type | Definition | Used for |
|---|---|---|
| `Duration` | `nominal Int` (milliseconds) | [Lengths of time](./values.md#duration) |
| `Url` | `nominal Text where url` | — |
| `Email` | `nominal Text where email` | — |
| `Uuid` | `nominal Text where uuid` | [IDs](./functions.md#fresh) |
| `Route` | `{path: Text, pattern: Text, params: Map(Text, Text), query: Map(Text, Text), query-all: Map(Text, List(Text)), hash: Option(Text)}` | [The current route](../routing/routes.md#route) |
| `HttpStatus` | `nominal Int where between(0, 599)` | [HTTP errors](../http/requests.md#http-error) |
| `HttpError` | `{status: HttpStatus, message: Text, body: Option(Text), headers: Map(Text, Text)}` | [HTTP errors](../http/requests.md#http-error) |
| `HttpResponse(T)` | `{status: HttpStatus, headers: Map(Text, Text), body: T}` | [The status and the headers](../http/requests.md#response) |
| `ServerEvent(T)` | `{event: Text, id: Text, data: T}` | [An event from a server](../http/streams.md#server-event) |
| `SocketError` | `{code: Int, message: Text}` | [Errors of a WebSocket](../http/streams.md#socket-error) |
| `HttpBody(T)` | `Json(T) \| Form(Map(Text, Text)) \| Multipart(Map(Text, FormValue)) \| Text(Text) \| Bytes(Bytes) \| Empty` | [The body of a request](../http/requests.md#body) |
| `FormValue` | `TextV(Text) \| NumberV(Float) \| BoolV(Bool) \| FileV(File)` | [The body of a request](../http/requests.md#body) |
| `FormData` | `Map(Text, FormValue)` | [The body of a request](../http/requests.md#body) |
| `Decoder` | One of `Decoder.Json(T)`, `Decoder.Text`, `Decoder.Bytes`, `Decoder.None`, `Decoder.Response(…)` and `Decoder.Event(…)` | [Reading a response](../http/requests.md#decode) |
| `IndexRange(K)` | `{lower: Option(K), upper: Option(K), lowerOpen: Bool, upperOpen: Bool}` | [Queries of IndexedDB](../http/storage.md#indexed-db) |
| `PanicInfo` | `{message: Text, location: Text, category: Text, cause: Option(Text), episode-id: Option(Text)}` | [Information on an error](../lifecycle/errors.md#app-error) |
| `RouteErrorInfo` | The fields of `PanicInfo` and `pattern: Text` | [Errors of a page](../lifecycle/errors.md#route-error) |

A `Decoder` is only for the `decode` of a request. It cannot be compared or shown ([E0201](../errors/types.md#e0201), [E0204](../errors/types.md#e0204)).
