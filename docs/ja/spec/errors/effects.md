# 11.6 `effect` とケイパビリティ {#effects}

[`effect`](../language/effects.md) と[ケイパビリティ](../stdlib/capabilities.md)に関するエラーです。

## E0104 `undef-effect` `init-not-effect-call` {#e0104}

| 種類 | 原因 |
|---|---|
| `undef-effect` | この名前の `effect` がない。名前は、`emit`、`on=名前.ok`、テストの `mocks` に書かれている。[`policy=share`](../language/effects.md#share) でない `effect` の `名前.refetch` も、このエラーになる |
| `init-not-effect-call` | [`init`](../language/app.md#init) に、`effect` の呼び出しではないものが書かれている |

```kumiki invalid E0104
tile SaveBtn = button(text="Save")

reducer save on=ui.click(SaveBtn) do= emit persist()
```

**直し方**: 綴りを直すか、`effect` を定義します。`init` には、`init=[load()]` のように呼び出しを書きます。定義しなくても使える `effect` は[標準の `effect`](../stdlib/effects.md) にあります。

## E0233 `policy-key-type` {#e0233}

[`latest-per-key`](../language/effects.md#policy) か [`share`](../language/effects.md#share) のキーが、リクエストを区別できない型です。`Float`、`File`、`Decoder` と、それらを含む型は使えません。`Set` の要素と `Map` のキーは、どの型でもかまいません。

```kumiki invalid E0233
effect quote cap=http.get in=Float out=Result(Text, HttpError)
             policy=latest-per-key($1)
             map-request={url: "/api/quote", query: {"price": $1.show}, decode: Decoder.Text}
```

**直し方**: `latest-per-key($1.show)` のように、リクエストを表す `Text` か `Int` を使います。式のない `share` は `in` の値をキーにするので、式を書きます。

## E0234 `reserved-effect-name` {#e0234}

`effect` に、[標準の `effect`](../stdlib/effects.md) と同じ名前が付いています。

```kumiki invalid E0234
effect log cap=http.post in=Text out=Result(Unit, HttpError)
           map-request={url: "/api/log", body: Json($1), decode: Decoder.None}
```

**直し方**: 別の名前にします。

## E0250 `undecided-json` {#e0250}

[リクエストの本文](../http/requests.md#body)にある値が、JSON での書き方の違う 2 つのユニオン型のどちらにも当てはまります。

```kumiki invalid E0250
type Level = None | Rough

effect save cap=http.post in=Unit out=Result(Unit, HttpError)
            map-request={url: "/api/level", body: Json({level: None}), decode: Decoder.None}
```

**直し方**: 型の決まったものから値を取ります。`effect` の `in` か、結果の型を書いた `fn` を使います。

## E0301 `missing-capability` {#e0301}

使っている `effect` のケイパビリティが、`app` の [`caps`](../language/app.md#caps) にありません。

```kumiki invalid E0301
tile HiBtn = button(text="Hi")
tile Home  = page(HiBtn)

reducer greet on=ui.click(HiBtn) do= emit toast({kind: "info", text: "Hi"})

app Greeter
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

**直し方**: メッセージに示されたケイパビリティを、`caps = [notification.show]` のように追加します。

## E0302 `unknown-capability` {#e0302}

`caps` や `effect` の `cap` に書いた名前が、[標準のケイパビリティ](../stdlib/capabilities.md#standard)でも、`kumiki.caps.json` に登録したケイパビリティでもありません。

```kumiki invalid E0302
effect save cap=storage.wite in=Text out=Result(Unit, Text)
            map-request={key: "note", value: $1}
```

**直し方**: メッセージが示す名前に綴りを直すか、[ケイパビリティを登録](../stdlib/capabilities.md#custom)します。

## W0225 `manifest-outside-project` {#w0225}

`caps` にあるケイパビリティが、プロジェクトの外の `kumiki.caps.json` だけに登録されています。同じ場所にも上の場所にも `package.json` が無いため、関係のないプログラムにも適用されます。

**直し方**: プログラムの隣に [`kumiki.caps.json`](../stdlib/capabilities.md#custom) を置くか、見つかったファイルの隣に `package.json` を置きます。

## E0303 `invalid-cancel-target` {#e0303}

`http.cancel` の `effect` の形が違います。`in=EffectId out=Unit` とし、`policy`、`retry`、`map-request` は書きません。

```kumiki invalid E0303
effect cancel cap=http.cancel in=Text out=Unit
```

**直し方**: `effect cancel cap=http.cancel in=EffectId out=Unit` と書きます。詳しくは[リクエストの取り消し](../language/effects.md#cancel)を見てください。

## E0306 `err-type-not-text` {#e0306}

`storage.*`、`session.*`、`indexed.*` の `effect` で、エラーの型が `Text` ではありません。

```kumiki invalid E0306
effect save cap=storage.write in=Int out=Result(Unit, HttpError)
            map-request={key: "count", value: $1}
```

**直し方**: `out=Result(Unit, Text)` と書きます。`storage.watch` では `out=Stream(T, Text)` です。エラーは、理由を表す文字列です。

## E0307 `err-type-not-http-error` {#e0307}

HTTP リクエストを送る `effect` で、エラーの型が `HttpError` ではありません。

```kumiki invalid E0307
effect load cap=http.get in=Unit out=Result(Text, Text)
            map-request={url: "/api/note", decode: Decoder.Text}
```

**直し方**: `out=Result(Text, HttpError)` と書きます。[届いた分から受け取る](../http/streams.md#response)なら `out=Stream(Text, HttpError)` です。[`HttpError`](../http/requests.md#http-error) には `status`、`message`、`body`、`headers` があります。

## E0308 `not-a-storage-write` {#e0308}

`storage.write` や `session.write` の `effect` のリクエストが、[使える形](../http/storage.md#requests)のどれでもありません。

```kumiki invalid E0308
effect save cap=storage.write in=Int out=Result(Unit, Text)
```

**直し方**: | すること | 書き方 |
|---|---|
| 値を保存する | `map-request={key: "count", value: $1}` |
| 値を削除する | `map-request={key: "count"}` |
| すべて削除する | `in=Unit` とし、`map-request` は書かない |

## E0309 `incomplete-request` {#e0309}

`effect` のリクエストに、ケイパビリティに必要なフィールドがありません。HTTP リクエストの `url` や、`storage.read` の `key` などです。

```kumiki invalid E0309
effect load cap=storage.read in=Text out=Result(Option(Text), Text)
```

**直し方**: `{key: $1}` のように、`map-request` にフィールドを書きます。ケイパビリティごとのフィールドは[ケイパビリティ](../stdlib/capabilities.md)にあります。

## E0310 `wrong-answer-type` {#e0310}

`effect` の `out` が、ケイパビリティの返す型と違います。

- 結果が 1 回だけのケイパビリティに [`Stream`](../http/streams.md#stream) を書いている。または、結果が何度も届く `socket.connect` か `storage.watch` に `Result` を書いている。
- 値の型が、次の表と違う。

| ケイパビリティ | 値の型 |
|---|---|
| `http.*`、`socket.connect` | `decode` の型 |
| `storage.read`、`storage.watch`、`session.read`、`key` のある `indexed.read` | `decode` の型の `Option` |
| `key` の無い `indexed.read` | `List` |
| 書き込みや送信、表示をするもの | `Unit` |

```kumiki invalid E0310
effect load cap=http.get in=Unit out=Result(Int, HttpError)
            map-request={url: "/api/count", decode: Decoder.Text}
```

**直し方**: `decode: Decoder.Json(Int)` のように、`out` と [`decode`](../http/requests.md#decode) の型を合わせます。

## E0311 `err-type-not-message` {#e0311}

`effect` のエラーの型が、ケイパビリティで決まっている型ではありません。

| ケイパビリティ | エラーの型 |
|---|---|
| `nav.push`、`nav.replace`、`clipboard.write`、`geo.read` | `{message: Text}` |
| `socket.connect`、`socket.send` | [`SocketError`](../http/streams.md#socket-error) |

```kumiki invalid E0311
effect copy cap=clipboard.write in=Text out=Result(Unit, Text)
```

**直し方**: `out=Result(Unit, {message: Text})` と書きます。

## W0229 `unhandled-read-failure` {#w0229}

保存した値を型に合わせて読む `effect` に、`.err` を受け取る `reducer` がありません。アプリの古いバージョンが保存した値を読めなくても気づかず、次の書き込みで失われます。

```kumiki invalid W0229
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = []

effect load cap=storage.read in=Unit out=Result(Option(List(Todo)), Text)
            map-request={key: "todos", decode: Decoder.Json(List(Todo))}

reducer loaded on=load.ok($saved, _) do= todos := $saved.get-or([])
```

**直し方**: `load.err($why, _)` の `reducer` を追加し、[書き込みを止めます](../http/storage.md#unreadable)。

## W0236 `unchecked-answer` {#w0236}

`http.*` か `socket.connect` のリクエストに、[`decode`](../http/requests.md#decode) がありません。サーバーの応答を確かめずに、`out=` の型の値として、`.ok` か `Stream` の `.item` に渡します。

```kumiki invalid W0236
type User = {id: Int, name: Text}

effect load cap=http.get in=Unit out=Result(User, HttpError)
            map-request={url: "/api/user"}
```

**直し方**: リクエストに `decode: Decoder.Json(User)` を追加します。`kumiki fix app.kumiki W0236` でも追加できます。`map-request` の無い `effect` は `emit` の値がリクエストなので、`in=` に `decode: Decoder` を加え、`emit` する値に `Decoder` を書きます。

応答の型が `Bytes` なら、`Decoder.Bytes` を使います。`{photo: Bytes}` のように `Bytes` を含む型は、JSON に `Bytes` が無いので、どの `Decoder` でも読めません。`Text` など、JSON にある型を `out=` に書きます。

## W0241 `capital-in-header-name` {#w0241}

[応答のヘッダー](../http/requests.md#response)を、大文字を含む名前で探しています。名前はすべて小文字なので、何も見つかりません。

```kumiki invalid W0241
slot wait : Text = ""

effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/note", decode: Decoder.Text}

reducer refused on=load.err($e, _) do= wait := $e.headers.get-or("Retry-After", "")
```

**直し方**: `"retry-after"` のように、名前を小文字で書きます。`kumiki fix app.kumiki W0241` でも直せます。

## W0230 `capability-without-provider` {#w0230}

`effect` のケイパビリティに実装が無いので、毎回失敗します。[実装が必要な](../stdlib/capabilities.md#standard)標準のケイパビリティか、`kumiki.caps.json` に登録したのに [`kumiki.providers.ts`](../stdlib/capabilities.md#providers) に実装が無いものです。

```kumiki invalid W0230
effect paste cap=clipboard.read in=Unit out=Result(Text, {message: Text})
```

**直し方**: [実装](../stdlib/capabilities.md#providers)を書き、ケイパビリティを [`kumiki.caps.json`](../stdlib/capabilities.md#custom) に登録します。`analytics.send` は、`app` に [`analytics`](../language/app.md#analytics) を書くだけで使えます。

## W0245 `unregistered-provider` {#w0245}

[`kumiki.providers.ts`](../stdlib/capabilities.md#providers) に、[標準のケイパビリティ](../stdlib/capabilities.md#standard)でも、[`kumiki.caps.json`](../stdlib/capabilities.md#custom) に登録したものでもない名前の実装があります。どの `effect` からも使えません。

```ts
export default {
  "payment.charge": charge, // 登録したのは payments.charge
};
```

**直し方**: 登録した名前に直すか、`kumiki.caps.json` に登録します。

## W0231 `unread-input-served` {#w0231}

[サーバーがブラウザに渡す](../runtime/ssr.md#server) `effect` の引数に、どこからも読まれない値があります。値はページに送られるので、訪問者に見えます。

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

**直し方**: `in=Text` として `emit greet($me.name)` のように、読む値だけを渡します。
