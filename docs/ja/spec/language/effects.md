# 1.5 `effect` レイヤ {#effect}

`effect` は、HTTP 通信や保存など、アプリの外へのリクエストを定義します。定義しただけでは何も起きません。`reducer` が [`emit`](./reducers.md#emit) すると実行され、結果はイベントとして `reducer` に届きます。

```kumiki fragment
type User = {id: Int, name: Text}

slot user : Option(User) = None

effect load-user
    cap         = http.get
    in          = Int
    out         = Result(User, HttpError)
    map-request = {url: "/api/users/{id}", params: {"id": $1.show}, decode: Decoder.Json(User)}

tile LoadBtn = button(text="読み込む")

reducer load   on=ui.click(LoadBtn)    do= emit load-user(1)
reducer loaded on=load-user.ok($u, _)  do= user := Some($u)
reducer failed on=load-user.err($e, _) do= user := None
```

この例の `load-user` は、番号を受け取ってユーザーを取得する `effect` です。

## 1.5.1 構文 {#syntax}

`effect` の書式は次のとおりです（[記法](./program.md#notation)）。

```ebnf
effect-def ::= 'effect' identifier clause+
clause     ::= 'cap' '=' capability
             | 'in' '=' type-expr
             | 'out' '=' type-expr
             | 'map-request' '=' expr
             | 'policy' '=' policy
             | 'retry' '=' retry

capability ::= identifier ('.' name)*
policy     ::= 'latest' | 'latest-per-key' '(' expr ')' | 'skip-while-running' | 'queue' | 'once'
             | 'debounce' '(' duration ')' | 'throttle' '(' duration ')'
             | 'share' ('(' (expr (',' 'fresh' '=' duration)? | 'fresh' '=' duration) ')')?
retry      ::= 'none' | 'linear' '(' int-literal ',' duration ')'
             | 'exponential' '(' int-literal ',' duration ',' number-literal ')'
duration   ::= int-literal ('ms' | 's' | 'm')
```

| 項目 | 必須 | 意味 |
|---|---|---|
| `cap` | 必須 | 使う[ケイパビリティ](../stdlib/capabilities.md)。`app` の [`caps`](./app.md#caps) にも書きます（無いと [E0301](../errors/effects.md#e0301)） |
| `in` | 必須 | `emit` で渡す値の型。渡す値が無いときは `Unit` |
| `out` | 必須 | 結果の型。ケイパビリティごとに書ける型が決まっています（[結果](#result)） |
| `map-request` | 任意 | 渡された値から、実際のリクエストを組み立てる式（[`map-request`](#map-request)） |
| `policy` | 任意 | 続けて `emit` されたときの扱い（[`policy`](#policy)） |
| `retry` | 任意 | 失敗したときの再試行（[`retry`](#retry)） |

項目の順序は自由です。同じ項目を 2 回書くと [E0008](../errors/program.md#e0008) です。

[標準の `effect`](../stdlib/effects.md)（`navigate` `navigate-replace` `navigate-back` `scroll-to` `toast` `confirm` `log`）と同じ名前は使えません（[E0234](../errors/effects.md#e0234)）。

## 1.5.2 結果 {#result}

`emit` したリクエストごとに、次のどちらか 1 つのイベントが起きます。

| イベント | 起きるとき | 1 つ目の値 | 2 つ目の値 |
|---|---|---|---|
| `名前.ok($value, $input)` | 成功した | 結果の値 | `emit` で渡した値 |
| `名前.err($error, $input)` | 失敗した | エラーの値 | `emit` で渡した値 |

`out` が [`Stream(T, E)`](../http/streams.md) の `effect` では、その前に `名前.item($value, $input)` が、結果の一部が届くたびに起きます。

値の型は、`cap` と `out` で決まります。

| `cap` | `out` に書く型 | `$value` の型 | `$error` の型 |
|---|---|---|---|
| `http.get` `http.post` `http.put` `http.patch` `http.delete` | `Result(T, HttpError)` か `Stream(T, HttpError)`（違うと [E0307](../errors/effects.md#e0307)） | `T` | [`HttpError`](../http/requests.md#http-error) |
| `storage.read` `storage.write` `session.*` `indexed.*` | `Result(T, Text)`（違うと [E0306](../errors/effects.md#e0306)） | `T` | `Text` |
| `storage.watch` | `Stream(T, Text)`（違うと [E0306](../errors/effects.md#e0306)） | `T` | `Text` |
| `socket.connect` | `Stream(T, SocketError)`（違うと [E0311](../errors/effects.md#e0311)） | `T` | [`SocketError`](../http/streams.md#socket-error) |
| `socket.send` | `Result(Unit, SocketError)`（違うと [E0311](../errors/effects.md#e0311)） | `()` | `SocketError` |
| `http.cancel` | `Unit`（違うと [E0303](../errors/effects.md#e0303)） | — | — |
| [そのほかのケイパビリティ](../stdlib/capabilities.md) | `Result(T, E)`。ホストが実装するものは `Stream(T, E)` でもよい | `T` | ホストの実装が返した値 |

`Stream` では、`T` は `.item` の `$value` の型です。`.ok` の `$value` は `()` です。

`.err` を受け取る `reducer` が 1 つも無いとき、失敗はコンソールにエラーとして出力されます。`kumiki smoke` などの検証では失敗になります。無視してよい失敗には、何もしない `reducer` を書きます。

## 1.5.3 `map-request` {#map-request}

`map-request` は、`in` の値からケイパビリティが受け取るリクエストを作る式です。式の中では、`emit` で渡された値を `$1` と書きます。

- リクエストに書けるフィールドはケイパビリティごとに決まっています。[HTTP リクエスト](../http/requests.md#request)、[保存のリクエスト](../http/storage.md#requests)、[そのほかのリクエスト](../stdlib/capabilities.md#requests)で定義します。無いフィールドを書くと [E0215](../errors/types.md#e0215)、必要なフィールドが足りないと [E0309](../errors/effects.md#e0309) です。
- `slot` を読むことと、`fn` を呼ぶことができます。
- `in=Unit` のとき、`$1` は使えません（[E0103](../errors/expressions.md#e0103)）。
- `map-request` を省略すると、`in` の値がそのままリクエストになります。

## 1.5.4 `policy` {#policy}

`policy` は、前のリクエストが終わる前に、同じ `effect` がもう一度 `emit` されたときの扱いを決めます。

| `policy` | 新しいリクエスト | 実行中のリクエスト |
|---|---|---|
| 省略 | すぐに始める | 続ける。両方の結果が届く |
| `latest` | すぐに始める | 中断する |
| `latest-per-key(式)` | すぐに始める | 式の値が同じものだけを中断する |
| `skip-while-running` | 実行中のリクエストが無ければ、すぐに始める。あれば `emit` を捨てる | 続ける |
| [`share`](#share) | 同じキーのリクエストを実行していなければ、すぐに始める。実行していれば `emit` を捨てる | 続ける |
| `queue` | 前のリクエストが終わってから始める | 続ける |
| `debounce(時間)` | 最後の `emit` から指定の時間がたったら始める。その間に次の `emit` があると、前の `emit` は捨てる | 読み取りは中断する。書き込みは続ける |
| `throttle(時間)` | すぐに始める。始めてから指定の時間がたつまで、次の `emit` を捨てる | 続ける |
| `once` | すぐに始める。同じ値での 2 回目以降の `emit` は捨てる | 続ける |

`policy` が中断したリクエストの結果は届きません。`.ok` も `.err` も起きません。そのため、`effect` の `.err` は失敗したリクエストで起き、新しいリクエストに置き換わったリクエストでは起きません。

読み取りとは、`http.get`、`storage.read`、`storage.watch`、`session.read`、`indexed.read`、`clipboard.read`、`geo.read`、`socket.connect` の `effect` です。ほかはすべて書き込みとして扱います。

`latest-per-key` の式では、`map-request` と同じように `$1` と `slot` を使えます。次の例は、ユーザーごとに最新のリクエストだけを残します。

```kumiki fragment
effect load-avatar
    cap         = http.get
    in          = {user: Int, size: Int}
    out         = Result(Bytes, HttpError)
    policy      = latest-per-key($1.user)
    map-request = {url: "/avatars/" + $1.user.show, decode: Decoder.Bytes}
```

式の型に `Float`、`File`、`Decoder` を含めることはできません（[E0233](../errors/effects.md#e0233)）。

### `share`: 1 回のリクエストを共有する {#share}

`share` を使うと、ページの各部分が、自分で表示するデータをそれぞれ読み込めます。同じデータのリクエストは、1 回しか送りません。

```kumiki fragment
type User = {id: Int, name: Text}

slot users : Map(Int, User) = {}

effect load-user
    cap         = http.get
    in          = Int
    out         = Result(User, HttpError)
    policy      = share(fresh=30s)
    map-request = {url: "/api/users/" + $1.show, decode: Decoder.Json(User)}

effect rename-user
    cap         = http.put
    in          = User
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/users/" + $1.id.show, body: Json($1), decode: Decoder.None}

tile Header  = text("ヘッダー")
tile Profile = text("プロフィール")

reducer header-needs  on=tile.mount(Header)        do= emit load-user(1)
reducer profile-needs on=tile.mount(Profile)       do= emit load-user(1)
reducer loaded        on=load-user.ok($user, $id)  do= users[$id] := $user
reducer renamed       on=rename-user.ok(_, $user)  do= emit load-user.refetch($user.id)
```

2 つの `tile` が読み込みを求めても、リクエストは 1 回で、`loaded` も 1 回だけ動きます。

| 書き方 | キー | 結果を新しいとみなす時間 |
|---|---|---|
| `share` | `emit` で渡した値 | なし |
| `share(fresh=時間)` | `emit` で渡した値 | 指定の時間 |
| `share(式)` | 式の値 | なし |
| `share(式, fresh=時間)` | 式の値 | 指定の時間 |

- キーが同じリクエストの実行中に `emit` しても、何も送りません。実行中のリクエストの結果を使います。
- キーが同じ結果がまだ新しいときに `emit` しても、何も送りません。`.ok` も `.err` も起きません。結果はすでに `slot` にあるからです。時間は最後の `.ok` から数えます。`.err` の結果は、新しいとはみなしません。
- `emit 名前.refetch(値)` は、どちらの場合でもリクエストを送ります。キーが同じ実行中のリクエストは中断し、その結果は届きません。データが変わったとわかっているときに使います。ほかの `policy` の `effect` には `.refetch` がありません（[E0104](../errors/effects.md#e0104)）。
- 式では、`latest-per-key` と同じように `$1` と `slot` を使えます。リクエストが `slot` の値でも変わるときに書きます。

アプリが終了するときは、次のように扱います。

- `debounce` や `queue` で待っている `storage.write` と `session.write` は、すぐに実行します。待っているほかのリクエストは捨てます。
- 実行中のリクエストは中断します。結果は届きません。
- [`app.stop`](../lifecycle/events.md#app-stop) の `reducer` が `emit` したリクエストは、`policy` に関係なくすぐに始めます。

## 1.5.5 `retry` {#retry}

`retry` は、失敗したリクエストを送り直す回数と間隔を決めます。回数には最初の 1 回を含みます。

| `retry` | 送る回数 | 間隔 |
|---|---|---|
| 省略、`none` | 1 回 | — |
| `linear(N, 時間)` | 最大 N 回 | 毎回、指定の時間 |
| `exponential(N, 時間, 倍率)` | 最大 N 回 | 1 回目の間隔は指定の時間。以降は前の間隔に倍率を掛ける |

`exponential(3, 200ms, 2.0)` は、最大 3 回送ります。1 回目が失敗した 200 ミリ秒後に 2 回目、2 回目が失敗した 400 ミリ秒後に 3 回目です。すべて失敗すると、最後のエラーで `.err` が起きます。

送り直すかどうかは、エラーの `status` で決まります。

| エラー | 送り直すか |
|---|---|
| `status` が 500 以上 | 送り直す |
| `status` が 0（接続できない、時間切れ） | 送り直す |
| `status` がそのほかの値 | 送り直さない |
| `status` が無い（`storage.*` など） | 送り直す |

結果が届き始めた後の失敗を送り直すかどうかは、[`Stream`](../http/streams.md) の種類ごとに決まっています。`.item` が起きると、回数は数え直しになります。

取り消したリクエストと、送る前に失敗したリクエスト（組み立てた URL が正しくない場合など）は送り直しません。

## 1.5.6 リクエストの取り消し {#cancel}

`emit` を式として書くと、始めたリクエストを表す [`EffectId`](../stdlib/types.md#effect-id) になります。ケイパビリティ `http.cancel` の `effect` にこの値を渡すと、そのリクエストを取り消します。

```kumiki fragment
slot running : EffectId = EffectId.none

effect export-all cap=http.get in=Unit out=Result(Text, HttpError)
                  map-request={url: "/api/export", decode: Decoder.Text}
effect cancel     cap=http.cancel in=EffectId out=Unit

tile StartBtn  = button(text="書き出す")
tile CancelBtn = button(text="中止")

reducer start on=ui.click(StartBtn)  do= running := emit export-all()
reducer stop  on=ui.click(CancelBtn) do= emit cancel(running)
reducer done  on=export-all.ok(_, _) do= running := EffectId.none
reducer fail  on=export-all.err($e, _) do= running := EffectId.none
```

- 実行中のリクエストを取り消すと、すぐに `.err` が起きます。その後に応答が来ても、届きません。エラーは `status` が 0、`message` が `"aborted"` の `HttpError` です。`socket.*` では `code` が 0 で `message` が同じ [`SocketError`](../http/streams.md#socket-error)、`storage.*` などでは `Text` の `"aborted"` です。
- `queue` や `debounce` で待っているリクエストを取り消すと、リクエストは始まりません。`.ok` も `.err` も起きません。
- 終わったリクエストや `EffectId.none` を取り消しても、何も起きません。
- `policy` が捨てた `emit` の `EffectId` は、代わりに残ったリクエストを指します。

## 1.5.7 実行中かどうかを調べる {#running}

`名前.running` は `Bool` の値で、その `effect` のリクエストを実行している間は `true` です。`名前.running(値)` は、その値を渡したリクエストだけを調べます。ボタンを待たせたり、読み込み中の印を出したりするために、`slot` を用意する必要はありません。

```kumiki fragment
type Note = {id: Int, title: Text}

slot notes : List(Note) = []

effect remove-note
    cap         = http.delete
    in          = Int
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/notes/" + $1.show, decode: Decoder.None}

tile RemoveBtn in=Note =
    button(text=$1.title + "を削除", disabled=remove-note.running($1.id), data-id=$1.id)

tile Notes = column(for n in notes RemoveBtn(n))

reducer remove  on=ui.click(RemoveBtn)    do= emit remove-note($el.data-id)
reducer removed on=remove-note.ok(_, $id) do= notes := notes.filter($1.id != $id)
reducer failed  on=remove-note.err(_, _)  do= ()
```

削除しているメモのボタンだけ、`disabled` が `true` になります。

- リクエストは、`emit` してから `.ok` か `.err` が起きるまで、実行中とみなします。`queue` や `debounce` で順番を待つ時間と、[`retry`](#retry) で次に送るまでの時間も含みます。
- [取り消した](#cancel)リクエストと、`policy` が中断したリクエストは、実行中ではありません。
- リクエストは、`emit` した `reducer` が終わってから始まり、結果を受け取る `reducer` が動く前に終わります。どちらの `reducer` から見ても、実行中ではありません。
- `latest-per-key` と `share` では、キーが同じになる値を区別しません。
- 答えが変わると、画面も更新されます。
- `.running` に渡す値は、`in` の型でなければなりません（[E0201](../errors/types.md#e0201)）。`in=Unit` の `effect` には渡せません（[E0213](../errors/expressions.md#e0213)）。
- `fn`（[E0305](../errors/expressions.md#e0305)）と `slot` の初期値（[E0304](../errors/reducers.md#e0304)）では使えません。`fn` には、答えを引数で渡します。
- `effect` と同じ名前の `slot` や `for` の変数などがある場所では、`名前` はその値を指します。

テストでは、実行中のリクエストを [`given.running`](../testing/tests.md#running) に書きます。

## 1.5.8 時間の長さ {#duration}

時間の長さは、整数と単位を続けて書きます。`policy`、`retry`、[`timer`](../lifecycle/events.md#timer) で使います。

| 単位 | 意味 | 例 |
|---|---|---|
| `ms` | ミリ秒 | `300ms` |
| `s` | 秒 | `5s` |
| `m` | 分 | `10m` |

上限は 2147483647 ミリ秒（約 24.8 日）です。式の中で時間の長さを扱うときは、[`Duration`](../stdlib/values.md#duration) 型の値を使います。
