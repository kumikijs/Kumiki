# 6.5 分割して届く結果 {#streams}

`out` が `Stream(T, E)` の [`effect`](../language/effects.md) は、1 回の `emit` に何度も結果を返します。結果の 1 つ 1 つをアイテムと呼び、`名前.item` の `reducer` が受け取ります。サーバーが書いている途中の応答を表示するとき、WebSocket のメッセージを受け取るとき、[ほかのタブでの変更](./storage.md#watch)を受け取るときに使います。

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

tile AskForm = form(input(bind=question, aria-label="質問"), button(text="質問する"))
tile StopBtn = button(text="止める")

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

1 回の `emit` で、次のイベントが起きます。

| イベント | 起きるとき | 1 つ目の値 | 2 つ目の値 |
|---|---|---|---|
| `名前.item($value, $input)` | アイテムが届くたび | `T` | `emit` で渡した値 |
| `名前.ok(_, $input)` | すべて届いて終わった。1 回だけ | `()` | `emit` で渡した値 |
| `名前.err($error, $input)` | 失敗した。1 回だけ | `E` | `emit` で渡した値 |

- 最後に起きるのは、`.ok` か `.err` のどちらか 1 回です。`.err` が起きても、`.item` の `reducer` が書いた値は残ります。
- 途中で止めるには、[取り消す](../language/effects.md#cancel)か、[`policy=latest`](../language/effects.md#policy) の `effect` をもう一度 `emit` します。
- [`名前.running`](../language/effects.md#running) は、最後のイベントが起きるまで `true` です。`.item` の `reducer` の中でも `true` です。
- アイテムが届くと、[`retry`](../language/effects.md#retry) の回数は数え直しになります。たとえば `linear(3, 1s)` は、アイテムが届かないまま 3 回続けて失敗すると終わります。
- `Stream` は、`out` の型全体としてだけ書けます（[E0252](../errors/types.md#e0252)）。アイテムを残すには、`List(T)` などの `slot` に加えていきます。
- `out` が `Result` の `effect` に `.item` はありません（[E0108](../errors/expressions.md#e0108)）。

`Stream` を書けるかどうかは、ケイパビリティで決まります（[E0310](../errors/effects.md#e0310)）。

| `cap` | `out` |
|---|---|
| `http.get` `http.post` `http.put` `http.patch` `http.delete` | `Result(T, HttpError)` なら応答をまとめて受け取り、`Stream(T, HttpError)` なら[届いた分から受け取る](#response) |
| `socket.connect` | `Stream(T, SocketError)`（[WebSocket](#socket)） |
| `storage.watch` | `Stream(Option(T), Text)`（[ほかのタブでの変更](./storage.md#watch)） |
| [ホストが実装する](../stdlib/capabilities.md#providers)もの | 実装に合わせる |
| そのほか | `Stream` は書けない |

## 6.5.2 応答を届いた分から受け取る {#response}

リクエストの[フィールド](./requests.md#request)は、ほかの HTTP リクエストと同じです。何を 1 つのアイテムとするかは、`decode` で決まります。

| `decode` | `text/event-stream` のアイテム | ほかの応答のアイテム | `T` |
|---|---|---|---|
| `Decoder.Json(T)` | イベントの `data` | 1 行。空の行は飛ばす | `T`。[JSON](./json.md) を `T` として読む |
| `Decoder.Text` | イベントの `data` | 届いた分の文字列 | `Text` |
| `Decoder.Bytes` | 届いた分のバイト列 | 届いた分のバイト列 | `Bytes` |
| `Decoder.Event(…)` | イベント | なし。`.err` になる | [`ServerEvent(T)`](#server-event) |

- 届いた分の文字列とバイト列は、通信の都合で区切られます。意味のある単位で読むには、つなげてから読みます。
- `data` が `[DONE]` のイベントは、アイテムになりません。そこで `.ok` が起きて終わります。
- 200 番台でない応答と、読めないアイテムは、`Stream` でないときと同じ [`HttpError`](./requests.md#http-error) になります。
- `Decoder.Response` と `Decoder.None` は使えません（[E0201](../errors/types.md#e0201)）。`decode` を省略すると、アイテムを JSON として読み、型を確かめずに渡します（[W0236](../errors/effects.md#w0236)）。
- `Accept` ヘッダーでは、`text/event-stream` と、`decode` が読む JSON の行か文字列を求めます。リクエストの `headers` で変えられます。
- [`timeout`](./configuration.md) は、応答が始まるまでの時間です。アイテムが届くまでの時間に制限はありません。

応答が始まった後に接続が切れたとき、[`retry`](../language/effects.md#retry) が送り直すのは、`text/event-stream` で応答された `http.get` だけです。最後のイベントの `id` を `Last-Event-ID` ヘッダーに付けるので、サーバーは続きから送れます。それ以外はすぐに失敗します。ほかのメソッドでは、サーバーが同じ処理を 2 回することになります。ほかの形式の応答は、最初の値からやり直しになります。

### イベントの名前と `id` {#server-event}

`Decoder.Event(…)` は、イベントの名前と `id` を、`data` と一緒に渡します。`data` は、括弧の中の `Decoder` で読みます。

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

`ServerEvent(T)` は、次のフィールドを持つレコードです。

| フィールド | 型 | 意味 |
|---|---|---|
| `event` | `Text` | イベントの名前。サーバーが付けないときは `"message"` |
| `id` | `Text` | サーバーが最後に付けた `id`。無いときは `""` |
| `data` | `T` | `data` から読んだ値 |

1 つのストリームでは、どのイベントも同じ型 `T` で読みます。名前ごとに `data` の形が違うときは、[`tag=` の付いたユニオン](./json.md#tag)で読むか、`Text` で受け取って [`T.from-json`](../stdlib/functions.md#from-json) で読みます。

## 6.5.3 WebSocket {#socket}

`socket.connect` は WebSocket を開きます。アイテムは、サーバーが送ったメッセージです。`socket.send` は、そこにメッセージを送ります。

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

tile SayForm = form(input(bind=draft, aria-label="メッセージ"), button(text="送る"))

reducer send on=ui.submit(SayForm) do= emit say({room: "lobby", text: draft})

tile Home = page(for m in messages text(m.from + ": " + m.text), SayForm, text(problem))

app Room
    caps   = [socket.connect, socket.send]
    routes = {"/" -> Home}
    init   = [listen("lobby")]
```

### リクエスト {#socket-requests}

| フィールド | 型 | `socket.connect` | `socket.send` |
|---|---|---|---|
| `url` | `Text` | [`base-url`](./configuration.md#base-url) が無ければ必須 | 同じ |
| `params`、`query` | [HTTP リクエスト](./requests.md#request)と同じ | 任意 | 任意 |
| `protocols` | `List(Text)` | 任意。サーバーに提案するサブプロトコル | — |
| `decode` | `Decoder.Json(T)`、`Decoder.Text`、`Decoder.Bytes` | 任意。メッセージの読み方 | — |
| `body` | `Json(値)`、`Text(文字列)`、`Bytes(バイト列)` | — | 必須。送る内容 |

- `http` の URL は `ws`、`https` の URL は `wss` で開きます。ホストを省いた URL は、ページと同じサーバーを指します。
- ブラウザは WebSocket にヘッダーを付けません。[アプリの `headers`](./configuration.md#headers) も送りません。トークンは、`query` か最初のメッセージで送ります。
- `socket.send` は、アプリが `query` まで同じ URL で開いた接続を使います。開いている途中なら、開くまで待ちます。接続が無ければ `"not connected"` で失敗します。
- `socket.send` の `.ok` は、メッセージをブラウザに渡したことを表します。サーバーに届いたことは表しません。
- 接続は、`socket.connect` が取り消されるか置き換えられたとき、メッセージを読めなかったとき、アプリが終了するときに閉じます。
- サーバーがコード 1000 か、コードなしで接続を閉じると、`socket.connect` の `.ok` が起きます。

### `SocketError` {#socket-error}

どちらの `.err` にも、`SocketError` が届きます。次のフィールドを持つレコードです。

| フィールド | 型 | 意味 |
|---|---|---|
| `code` | `Int` | 接続を閉じたコード。閉じたためではないときは 0 |
| `message` | `Text` | 失敗の理由 |

| 失敗 | `code` | `message` | [`retry`](../language/effects.md#retry) がやり直すか |
|---|---|---|---|
| サーバーが 1000 以外のコードで閉じた | そのコード。4000 から 4999 までは、サーバーが独自に決めたもの | サーバーが伝えた理由。無ければ `"closed with "` とコード | やり直す |
| 接続できない | 1006 | `"could not connect"` | やり直す |
| 接続が切れた | 1006 | `"connection lost"` | やり直す |
| 開いた接続が無いときの `socket.send` | 0 | `"not connected"` | やり直す |
| メッセージを読めない、または型に合わない | 0 | `"decode failed: "` で始まる理由 | やり直さない |
| [取り消し](../language/effects.md#cancel) | 0 | `"aborted"` | やり直さない |
| 送れないリクエスト（URL や内容が正しくない） | 0 | 理由 | やり直さない |
