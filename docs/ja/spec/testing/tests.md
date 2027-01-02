# 8.1 `test` レイヤ {#test}

`test` は、プログラムのほかの定義に期待する動作を書く定義です。[`kumiki test`](./runner.md) で実行します。本番用のビルドには含まれません。

```kumiki fragment
slot count : Int = 0

tile AddBtn = button(text="+1")

reducer add on=ui.click(AddBtn) do= count := count + 1

test add-adds-one =
    reducer-test add
        given  = {slots: {count: 1}, event: {type: ui.click, target: AddBtn}}
        expect = {slots: {count: 2}}
```

このテストは、`count` が 1 の状態で `reducer` の `add` を実行し、`count` が 2 になることを確かめます。

## 8.1.1 構文 {#syntax}

`test` の書式は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
test-def  ::= 'test' identifier '=' test-expr
test-expr ::= reducer-test | property-test | tile-test | episode-test
```

テストは 4 種類あります。

| 種類 | 確かめること |
|---|---|
| [`reducer-test`](./reducer-test.md) | 1 つの `reducer` が書き込む `slot` の値と、発行する `effect` |
| [`property-test`](./property-test.md) | 自動で作ったさまざまな値に対して、式が `true` になること |
| [`tile-test`](./tile-test.md) | `tile` が表示する要素 |
| [`episode-test`](./episode-test.md) | ログに記録した操作をもう一度実行しても、同じ結果になること |

`given` にはテストを始めるときの状態を、`expect` には期待する結果を書きます。書ける項目は、種類ごとに次のとおりです。

| 種類 | `given` の項目 | `expect` の項目 |
|---|---|---|
| `reducer-test` | `slots` `running` `event` `mocks` `time` `random` `fresh` | `slots` `effects` `panic` |
| `property-test` | `slots` `running` `event` `time` `random` `fresh` | `expect` はなし。条件を `invariant` に書く |
| `tile-test` | `slots` `running` `in` `time` `random` `fresh` | 項目はなし。`tile` の式を書く |
| `episode-test` | `given` はなし。ログを `load` で指定する | `slots-equal` `no-panics` `no-errors` |

- 表に無い項目は [E0714](../errors/tests.md#e0714) です。
- 項目の値の形が違うとき（`slots` がレコードでないなど）は [E0713](../errors/tests.md#e0713) です。

## 8.1.2 `slot` の値 {#slots}

`slots` は、`slot` の名前と値を並べたレコードです。

- `given` に書かなかった `slot` は、初期値です。ほかのテストの結果は引き継ぎません。
- `expect` に書かなかった `slot` は、比較しません。
- 値には式を書けます。`slot` の型と違う値は [E0201](../errors/types.md#e0201)、存在しない `slot` は [E0103](../errors/expressions.md#e0103) です。
- テストに書いた値が `slot` の[条件](../language/types.md#refinement)を満たすかは検査しません。

### 現在のルート {#route}

`slots` には、[現在のルート](../routing/routes.md#route) `route` も書けます。

- `given` には、必要なフィールドだけを書きます。書かなかったフィールドは `{path: "/", pattern: "/", params: {}, query: {}, query-all: {}, hash: None}` の値になります。
- `query` と `query-all` は、片方だけ書くと、もう片方もその値に合わせて決まります。
- `expect` には、`query-all` のほかのすべてのフィールドを書きます（[E0214](../errors/types.md#e0214)）。
- [ルートのイベント](../routing/events.md)で使う `$route` も、同じ値です。

```kumiki fragment
slot title : Text = ""

tile TitleBtn = button(text="題名を読む")

reducer read-title on=ui.click(TitleBtn) do= title := route.params.get-or("id", "none")

test reads-the-id =
    reducer-test read-title
        given  = {slots: {route: {pattern: "/posts/:id", params: {"id": "7"}}}}
        expect = {slots: {title: "7"}}
```

## 8.1.3 イベント {#event}

`event` には、`reducer` が受け取るイベントを書きます。イベントの値を読まない `reducer` では、省略できます。

| フィールド | 値 |
|---|---|
| `type` | イベントの名前。[`on=`](../language/reducers.md#triggers) の書き方から、かっこを除いたもの。`ui.click`、`timer`、`save.ok`、`app.error` など |
| `target` | `ui.*` では `tile` の名前、タイマーでは `name=` の名前 |
| それ以外 | イベントが運ぶ値（下の表） |

`tile` とルートのイベントは、`tile.mount(Card)`、`route.enter("/")` のように、対象を `type` に書けます。

| イベント | 書ける値 |
|---|---|
| `ui.*` | `key: "Enter"` などの[イベントの値](../stdlib/events.md#payload)と、要素のデータ用の prop。`shift`、`ctrl`、`alt`、`meta` を省くと `false` |
| `name.item` | アイテムの `value` と、`emit` に渡した値の `key` |
| `name.ok` | 結果の `value` と、`emit` に渡した値の `key` |
| `name.err` | エラーの `error` と、`key` |
| `confirm.answer` | `confirm` に渡した値の `value` |
| `app.http-401` など | エラーの `error` と、失敗した `effect` の名前の `effect` |
| `app.error` | [`PanicInfo`](../lifecycle/errors.md#app-error) のフィールド。省いたものは `""`、`None`、`"unknown"` のいずれか |
| `route.error` | [`RouteErrorInfo`](../lifecycle/errors.md#route-error) のフィールド。省いたものは `app.error` と同じ |

```kumiki fragment
slot status : Text = ""

effect save
    cap         = storage.write
    in          = Text
    out         = Result(Unit, Text)
    map-request = {key: "draft", value: $1}

reducer failed on=save.err($error, _) do= status := "保存できません: " + $error

test save-failed =
    reducer-test failed
        given  = {event: {type: save.err, error: "disk full"}}
        expect = {slots: {status: "保存できません: disk full"}}
```

- `type`、`target`、`key` が、`reducer` の `on=` と合わないときは [E0716](../errors/tests.md#e0716) です。
- イベントが運ばない値は [E0108](../errors/expressions.md#e0108)、型の違う値は [E0201](../errors/types.md#e0201) です。
- `name.item`、`name.ok`、`name.err`、`confirm.answer`、`app.http-401` などでは、`reducer` の `on=` が名前を付けた値を省略できません（[E0214](../errors/types.md#e0214)）。

## 8.1.4 実行中のリクエスト {#running}

`running` には、テストを始めるときに[実行中](../language/effects.md#running)のリクエストを並べます。省略すると、実行中のリクエストはありません。

```kumiki fragment
type Note = {id: Int, title: Text}

effect remove-note
    cap         = http.delete
    in          = Int
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/notes/" + $1.show, decode: Decoder.None}

tile RemoveBtn in=Note =
    button(text="削除", disabled=remove-note.running($1.id))

test the-button-waits =
    tile-test RemoveBtn
        given  = {in: {id: 1, title: "牛乳を買う"}, running: [remove-note(1)]}
        expect = button(text="削除", disabled=true)
```

| 書き方 | 実行中のリクエスト |
|---|---|
| `remove-note` | リクエストが 1 つ。`remove-note.running` だけが `true` になる。渡した値は決まらない |
| `remove-note(1)` | この値を渡したリクエスト |

存在しない `effect` は [E0104](../errors/effects.md#e0104) です。`5` のように `effect` の名前でないものは [E0713](../errors/tests.md#e0713) です。

## 8.1.5 時刻・乱数・ID {#environment}

[`now`、`random()`、`T.fresh()`](../stdlib/functions.md) の値は、実行するたびに変わります。毎回同じ値にするには、その値を書きます。

| 項目 | 型 | 内容 |
|---|---|---|
| `time` | `Time` | `now` の値。テストの間は進まない |
| `random` | `List(Float)` | `random()` の値を、使う順に並べたもの。0 以上 1 未満の数 |
| `fresh` | `List(Text)` | `fresh()` が作る ID を、使う順に並べたもの |

```kumiki fragment
slot due : Time = now

tile Due = text("あと " + (due.diff(now).to-ms / 86400000).floor.show + " 日")

test shows-the-days-left =
    tile-test Due
        given  = {time: Time.parse("2026-03-07T09:00:00Z").get, slots: {due: now.plus(Duration.d(3))}}
        expect = text("あと 3 日")
```

- テストのどこでも、この値を使います。`slot` の初期値、`given` のほかの項目、`expect` でも同じです。
- 書かなかったものは、アプリと同じ値になります。
- `random()` や `fresh()` の呼び出しがリストの値より多いと、テストは失敗します。
- `property-test` では、条件を試すたびに、リストを先頭から使います。

## 8.1.6 値の比較 {#compare}

期待する値と実際の値は、[`==`](../language/expressions.md#operators) と同じ方法で比べます。ただし、`NaN` どうしは等しいとみなします。レコードは、すべてのフィールドが等しいときに一致します。
