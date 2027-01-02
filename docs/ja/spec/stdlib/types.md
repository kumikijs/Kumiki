# 2.1 組み込み型 {#types}

組み込み型は、定義せずに使える型です。自分で型を定義する方法は [`type` レイヤ](../language/types.md)を参照してください。

## 2.1.1 基本の型 {#primitives}

| 型 | 値 | 値の作り方 |
|---|---|---|
| `Text` | 文字列 | `"hello"` |
| `Int` | 整数。正確に表せるのは -9007199254740991 から 9007199254740991 まで | `42`、`-7` |
| `Float` | 小数（64 ビット浮動小数点数） | `3.14` |
| `Bool` | 真偽値 | `true`、`false` |
| `Unit` | 1 つだけの値。値が無いことを表す | `()` |
| `Time` | 時刻（ミリ秒単位） | [`now`](./functions.md#now)、[`Time.parse`](./values.md#time) |
| `Bytes` | バイト列 | [`Bytes.from-text`](./values.md#bytes) など |
| `File` | ユーザーが選んだファイル | [ファイルの入力欄](../forms/controls.md#file)のイベントで受け取る |
| `EffectId` | 発行した `effect` のリクエストを指す値 | [`emit`](../language/effects.md#cancel) の結果、`EffectId.none` |

整数を `Float` の場所に書けます。逆はできません。

### `File` {#file}

`File` は、次のフィールドを読める値です。中身のバイト列は読めません。サーバーへ送るには [`Multipart`](../http/requests.md#body)、画像として表示するには [`file-url`](./functions.md#file-url) を使います。

| フィールド | 型 | 値 |
|---|---|---|
| `name` | `Text` | ファイル名 |
| `size` | `Int` | 大きさ（バイト） |
| `type` | `Text` | MIME タイプ。わからないときは `""` |

### `EffectId` {#effect-id}

`EffectId` は、発行したリクエストを 1 つ指します。[リクエストの取り消し](../language/effects.md#cancel)に使います。

- `EffectId.none` は、どのリクエストも指さない値です。`slot` の初期値に使います。
- できるのは、`==` と `!=` での比較、`slot` への保存、`effect` への受け渡しだけです。文字列として表示したり計算したりすると [E0204](../errors/types.md#e0204) です。
- `policy=latest` と `skip-while-running` の `effect` では、何度発行しても同じ `EffectId` になり、いま実行中のリクエストを指します。`latest-per-key` と `share` では、キーが同じ間は同じ `EffectId` です。

## 2.1.2 型引数を取る型 {#generics}

| 型 | 値 | 例 |
|---|---|---|
| `List(T)` | `T` の値を順に並べたもの | `[1, 2, 3]` |
| `Map(K, V)` | `K` のキーと `V` の値の対応 | `{"a": 1}` |
| `Set(T)` | 重複のない `T` の集まり | `["a", "b"].to-set` |
| `Option(T)` | `Some(T)` か `None`。値が無い場合があることを表す | `Some(3)`、`None` |
| `Result(T, E)` | `Ok(T)` か `Err(E)`。成功か失敗を表す | `Ok(3)`、`Err("失敗")` |
| `Tuple(A, B, …)` | 2 つ以上の値の組 | `(1, "a")` |

使えるメソッドは[コレクション](./collections.md)で定義します。

`Stream(T, E)` は、値の型ではありません。[結果が分割して届く](../http/streams.md) `effect` の `out` にだけ書きます（[E0252](../errors/types.md#e0252)）。

`Map` のキーと `Set` の要素には、`Decoder` を含む型を使えません（[E0204](../errors/types.md#e0204)）。

## 2.1.3 用途が決まった型 {#domain}

次の型は、標準ライブラリが定義しています。

| 型 | 定義 | 使う場所 |
|---|---|---|
| `Duration` | `nominal Int`（ミリ秒） | [時間の長さ](./values.md#duration) |
| `Url` | `nominal Text where url` | — |
| `Email` | `nominal Text where email` | — |
| `Uuid` | `nominal Text where uuid` | [ID](./functions.md#fresh) |
| `Route` | `{path: Text, pattern: Text, params: Map(Text, Text), query: Map(Text, Text), query-all: Map(Text, List(Text)), hash: Option(Text)}` | [現在のルート](../routing/routes.md#route) |
| `HttpStatus` | `nominal Int where between(0, 599)` | [HTTP のエラー](../http/requests.md#http-error) |
| `HttpError` | `{status: HttpStatus, message: Text, body: Option(Text), headers: Map(Text, Text)}` | [HTTP のエラー](../http/requests.md#http-error) |
| `HttpResponse(T)` | `{status: HttpStatus, headers: Map(Text, Text), body: T}` | [状態コードとヘッダー](../http/requests.md#response) |
| `ServerEvent(T)` | `{event: Text, id: Text, data: T}` | [サーバーからのイベント](../http/streams.md#server-event) |
| `SocketError` | `{code: Int, message: Text}` | [WebSocket のエラー](../http/streams.md#socket-error) |
| `HttpBody(T)` | `Json(T) \| Form(Map(Text, Text)) \| Multipart(Map(Text, FormValue)) \| Text(Text) \| Bytes(Bytes) \| Empty` | [リクエストの本文](../http/requests.md#body) |
| `FormValue` | `TextV(Text) \| NumberV(Float) \| BoolV(Bool) \| FileV(File)` | [リクエストの本文](../http/requests.md#body) |
| `FormData` | `Map(Text, FormValue)` | [リクエストの本文](../http/requests.md#body) |
| `Decoder` | `Decoder.Json(T)`、`Decoder.Text`、`Decoder.Bytes`、`Decoder.None`、`Decoder.Response(…)`、`Decoder.Event(…)` のどれか | [応答の読み方](../http/requests.md#decode) |
| `IndexRange(K)` | `{lower: Option(K), upper: Option(K), lowerOpen: Bool, upperOpen: Bool}` | [IndexedDB の検索](../http/storage.md#indexed-db) |
| `PanicInfo` | `{message: Text, location: Text, category: Text, cause: Option(Text), episode-id: Option(Text)}` | [エラーの情報](../lifecycle/errors.md#app-error) |
| `RouteErrorInfo` | `PanicInfo` のフィールドと `pattern: Text` | [ページのエラー](../lifecycle/errors.md#route-error) |

`Decoder` の値は、リクエストの `decode` に渡すためのものです。比較も表示もできません（[E0201](../errors/types.md#e0201)、[E0204](../errors/types.md#e0204)）。
