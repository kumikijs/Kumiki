# 6.5 Answers in Parts {#streams}

An [`effect`](../language/effects.md) whose `out` is a `Stream(T, E)` answers many times for one `emit`. Each answer is an item, and a `reducer` on `name.item` takes it. Write one for a response to show while the server is still writing it, for the messages of a WebSocket, and for the [changes another tab makes](./storage.md#watch).

```kumiki
type Piece = {text: Text}

slot question : Text     = ""
slot answer   : Text     = ""
slot problem  : Text     = ""
slot asked    : EffectId = EffectId.none

effect ask
    cap         = http.post
    in          = Text
    out         = Stream(Piece, HttpError)
    map-request = {url: "/api/answers", body: Json({question: $1}), decode: Decoder.Json(Piece)}

effect stop
    cap = http.cancel
    in  = EffectId
    out = Unit

reducer wrote  on=ask.item($piece, _) do= answer := answer + $piece.text
reducer failed on=ask.err($e, _)      do= problem := $e.message

tile AskForm = form(input(bind=question, aria-label="Question"), button(text="Ask"))
tile StopBtn = button(text="Stop")

reducer send
    on=ui.submit(AskForm)
    do= answer  := ""
        problem := ""
        asked   := emit ask(question)

reducer give-up on=ui.click(StopBtn) do= emit stop(asked)

tile Home = page(AskForm, text(answer), text(problem), when(ask.running, StopBtn))

app Answers
    caps   = [http.post, http.cancel]
    routes = {"/" -> Home}
    init   = []
```

## 6.5.1 `Stream(T, E)` {#stream}

One `emit` raises these events.

| Event | Raised | First value | Second value |
|---|---|---|---|
| `name.item($value, $input)` | for each item, as it arrives | a `T` | the value passed to `emit` |
| `name.ok(_, $input)` | once, when nothing more comes | `()` | the value passed to `emit` |
| `name.err($error, $input)` | once, when it failed | an `E` | the value passed to `emit` |

- The last event is one `.ok` or one `.err`. What the reducers on `.item` have written stays after an `.err`.
- To stop one, [cancel](../language/effects.md#cancel) it, or give the effect [`policy=latest`](../language/effects.md#policy) and emit it again.
- [`name.running`](../language/effects.md#running) is `true` until the last event. A `reducer` on `.item` reads `true` too.
- Each item starts the count of [`retry`](../language/effects.md#retry) anew. So `linear(3, 1s)` gives up after three failures without an item in between.
- `Stream` can only be the whole type of an `out` ([E0252](../errors/types.md#e0252)). To keep the items, add each to a `slot`, such as a `List(T)`.
- An effect whose `out` is a `Result` has no `.item` ([E0108](../errors/expressions.md#e0108)).

The capability decides whether there is a `Stream` ([E0310](../errors/effects.md#e0310)).

| `cap` | `out` |
|---|---|
| `http.get` `http.post` `http.put` `http.patch` `http.delete` | `Result(T, HttpError)` takes the whole response, and `Stream(T, HttpError)` [takes it as it arrives](#response) |
| `socket.connect` | `Stream(T, SocketError)` ([WebSocket](#socket)) |
| `storage.watch` | `Stream(Option(T), Text)` ([Changes in another tab](./storage.md#watch)) |
| one that [the host implements](../stdlib/capabilities.md#providers) | as the implementation answers |
| any other | no `Stream` |

## 6.5.2 A Response as It Arrives {#response}

The request has the same [fields](./requests.md#request) as any HTTP request. `decode` says what an item is.

| `decode` | An item of a `text/event-stream` | An item of any other response | `T` |
|---|---|---|---|
| `Decoder.Json(T)` | the `data` of an event | a line. An empty one is skipped | `T`, read from [JSON](./json.md) |
| `Decoder.Text` | the `data` of an event | the text that has arrived | `Text` |
| `Decoder.Bytes` | the bytes that have arrived | the bytes that have arrived | `Bytes` |
| `Decoder.Event(…)` | an event | none. It is an `.err` | [`ServerEvent(T)`](#server-event) |

- The text or the bytes that have arrived end wherever the network cut them. Put them together to read them.
- An event whose `data` is `[DONE]` is no item. It ends the stream with `.ok`.
- A response outside the 200s, and an item that cannot be read, are the same [`HttpError`](./requests.md#http-error) as without a `Stream`.
- `Decoder.Response` and `Decoder.None` cannot be used ([E0201](../errors/types.md#e0201)). Without a `decode` the items are read as JSON, without a check of their type ([W0236](../errors/effects.md#w0236)).
- The `Accept` header asks for `text/event-stream`, and for lines of JSON or for text as `decode` reads them. The `headers` of the request can name another.
- The [`timeout`](./configuration.md) is the time until the response begins. The items may take any time.

When the connection is lost after the response began, [`retry`](../language/effects.md#retry) sends only an `http.get` again that is answered with a `text/event-stream`. Its header `Last-Event-ID` is the `id` of the last event, from which the server can go on. Any other fails at once: another method would have the server do the work a second time, and another response would begin again from its first item.

### The Name and the `id` of an Event {#server-event}

`Decoder.Event(…)` hands on the name and the `id` of an event beside its `data`, which is read by the decoder in the parentheses.

```kumiki fragment
type Order = {id: Int, total: Int}

slot orders : List(Order) = []
slot closed : Bool        = false

effect follow-orders
    cap         = http.get
    in          = Unit
    out         = Stream(ServerEvent(Order), HttpError)
    retry       = exponential(5, 1s, 2.0)
    map-request = {url: "/api/orders/events", decode: Decoder.Event(Decoder.Json(Order))}

reducer came
    on=follow-orders.item($arrived, _)
    do= if $arrived.event == "placed" then orders := orders.push($arrived.data)

reducer ended on=follow-orders.ok(_, _)  do= closed := true
reducer lost  on=follow-orders.err(_, _) do= closed := true
```

A `ServerEvent(T)` is a record of these fields.

| Field | Type | Meaning |
|---|---|---|
| `event` | `Text` | The name of the event, `"message"` when the server gives none |
| `id` | `Text` | The last `id` that the server gave, or `""` |
| `data` | `T` | The value read from the data |

The type of every event in one stream is the same `T`. When each name has data of its own, read it with a [union with `tag=`](./json.md#tag), or as a `Text` with [`T.from-json`](../stdlib/functions.md#from-json).

## 6.5.3 WebSocket {#socket}

`socket.connect` opens a WebSocket, and its items are the messages the server sends. `socket.send` sends a message on it.

```kumiki
type Message = {from: Text, text: Text}

slot messages : List(Message) = []
slot draft    : Text          = ""
slot problem  : Text          = ""

effect listen
    cap         = socket.connect
    in          = Text
    out         = Stream(Message, SocketError)
    retry       = linear(5, 1s)
    map-request = {url: "/rooms/{room}", params: {"room": $1}, decode: Decoder.Json(Message)}

effect say
    cap         = socket.send
    in          = {room: Text, text: Text}
    out         = Result(Unit, SocketError)
    map-request = {url: "/rooms/{room}", params: {"room": $1.room}, body: Json({text: $1.text})}

reducer came    on=listen.item($message, _) do= messages := messages.push($message)
reducer lost    on=listen.err($e, _)        do= problem := $e.message
reducer said    on=say.ok(_, _)             do= draft := ""
reducer not-said on=say.err($e, _)          do= problem := $e.message

tile SayForm = form(input(bind=draft, aria-label="Message"), button(text="Send"))

reducer send on=ui.submit(SayForm) do= emit say({room: "lobby", text: draft})

tile Home = page(for m in messages text(m.from + ": " + m.text), SayForm, text(problem))

app Room
    caps   = [socket.connect, socket.send]
    routes = {"/" -> Home}
    init   = [listen("lobby")]
```

### Requests {#socket-requests}

| Field | Type | `socket.connect` | `socket.send` |
|---|---|---|---|
| `url` | `Text` | required, unless there is a [`base-url`](./configuration.md#base-url) | the same |
| `params`, `query` | as for an [HTTP request](./requests.md#request) | optional | optional |
| `protocols` | `List(Text)` | optional. The subprotocols to offer the server | — |
| `decode` | `Decoder.Json(T)`, `Decoder.Text` or `Decoder.Bytes` | optional. How to read a message | — |
| `body` | `Json(value)`, `Text(text)` or `Bytes(bytes)` | — | required. What to send |

- A URL of `http` is opened as `ws`, and one of `https` as `wss`. One without a host belongs to the page.
- A browser sends no headers with a WebSocket, not even the [`headers` of the app](./configuration.md#headers). Send a token in the `query` or in the first message.
- `socket.send` uses the socket that the app opened at the same URL, `query` included. While that is being opened it waits. When there is none, it fails with `"not connected"`.
- The `.ok` of `socket.send` says that the message was handed to the browser, not that the server has it.
- The socket is closed when `socket.connect` is cancelled or replaced, when a message cannot be read, and as the app stops.
- `socket.connect` raises `.ok` when the server closes the socket with the code 1000, or with none.

### `SocketError` {#socket-error}

The `.err` of both carries a `SocketError`, a record of these fields.

| Field | Type | Meaning |
|---|---|---|
| `code` | `Int` | The code the socket was closed with, or 0 when it was not closed |
| `message` | `Text` | Why it failed |

| Failure | `code` | `message` | [`retry`](../language/effects.md#retry) tries again |
|---|---|---|---|
| the server closed it with another code than 1000 | that code. From 4000 to 4999 it is the server's own | the reason the server gave, or `"closed with "` and the code | yes |
| no connection | 1006 | `"could not connect"` | yes |
| the connection was lost | 1006 | `"connection lost"` | yes |
| `socket.send` without an open socket | 0 | `"not connected"` | yes |
| a message that cannot be read or does not fit the type | 0 | the reason, after `"decode failed: "` | no |
| a [cancel](../language/effects.md#cancel) | 0 | `"aborted"` | no |
| a request that cannot be sent, for its URL or its body | 0 | the reason | no |
