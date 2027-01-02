# 8.2 `reducer-test` {#reducer-test}

`reducer-test` は、1 つの `reducer` を 1 回実行し、`slot` の値と、発行した `effect` を比べます。

```kumiki fragment
type TodoId = nominal Text
type Todo   = {text: Text, done: Bool}

slot draft : Text              = ""
slot todos : Map(TodoId, Todo) = {}

effect save
    cap         = storage.write
    in          = Map(TodoId, Todo)
    out         = Result(Unit, Text)
    map-request = {key: "todos", value: $1}

tile AddForm = form(input(bind=draft), button(text="追加", type="submit"))

reducer add
    on=ui.submit(AddForm)
    do= todos[TodoId.fresh()] := {text: draft, done: false}
        draft := ""
        emit save(todos)

test add-saves =
    reducer-test add
        given  = {slots: {draft: "牛乳"}, event: {type: ui.submit, target: AddForm}}
        expect = {
            slots:   {todos: {<any-id>: {text: "牛乳", done: false}}, draft: ""},
            effects: [save(<slots.todos>)]
        }
```

## 8.2.1 構文 {#syntax}

`reducer-test` の書式は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
reducer-test ::= 'reducer-test' identifier
                 'given'  '=' '{' (given-part (',' given-part)*)? '}'
                 'expect' '=' '{' (expect-part (',' expect-part)*)? '}'

given-part   ::= 'slots' ':' record | 'running' ':' '[' (running (',' running)*)? ']'
               | 'event' ':' event | 'mocks' ':' mocks
               | 'time' ':' expr | 'random' ':' expr | 'fresh' ':' expr
expect-part  ::= 'slots' ':' record | 'effects' ':' '[' (emitted (',' emitted)*)? ']' | 'panic' ':' expr

running      ::= identifier ('(' expr? ')')?
event        ::= '{' (field (',' field)*)? '}'
mocks        ::= '{' (identifier ':' mock (',' identifier ':' mock)*)? '}'
mock         ::= outcome | 'delay' '(' expr ',' outcome ')' | 'stream' '(' list (',' outcome)? ')'
outcome      ::= 'ok' '(' expr ')' | 'err' '(' expr ')'
emitted      ::= identifier ('.' 'refetch')? ('(' expr? ')')?
```

| 項目 | 意味 |
|---|---|
| `given.slots` | 実行前の [`slot` の値](./tests.md#slots) |
| `given.running` | 実行前から[実行中のリクエスト](./tests.md#running) |
| `given.event` | `reducer` が受け取る[イベント](./tests.md#event) |
| `given.mocks` | [`effect` の結果](#mocks) |
| `given.time`、`given.random`、`given.fresh` | [`now`、`random()`、`fresh()` の値](./tests.md#environment) |
| `expect.slots` | 実行後の `slot` の値 |
| `expect.effects` | [発行した `effect`](#effects)。発行した順に書く。省略すると、1 つも発行しないことを期待する |
| `expect.panic` | パニックの[メッセージの一部](#panic) |

## 8.2.2 `expect.effects` {#effects}

`effects` には、発行する `effect` を 1 つずつ書きます。

| 書き方 | 一致するもの |
|---|---|
| `save` | `save` の発行。渡した値は問わない |
| `save(todos)` | その値を渡した `save` の発行 |
| `reload()` | `in=Unit` の `effect` の発行 |
| `load-user.refetch(1)`、`load-user.refetch` | [`refetch`](../language/effects.md#share) による発行。ほかの書き方とは一致しない |

- 存在しない `effect` は [E0104](../errors/effects.md#e0104) です。
- `5` のように `effect` の名前でないものは [E0713](../errors/tests.md#e0713) です。

## 8.2.3 ワイルドカード {#wildcards}

ワイルドカードは、テストを書く時点では決まらない値の代わりに書きます。書けるのは、`reducer-test` の `expect` の中だけです（[E0109](../errors/tests.md#e0109)）。

| 書き方 | 一致するもの |
|---|---|
| `<any-id>` | どの値にも一致する |
| `<slots.todos>` | 実行後の `todos` の値 |

ワイルドカードは、値、`Map` のキー、`Set` の要素、`effect` に渡した値として書けます。キーや要素に書いたワイルドカードは、1 つにつき 1 件に一致します。たとえば `{<any-id>: "a", <any-id>: "b"}` は、`"a"` と `"b"` を 1 件ずつ持つ、ちょうど 2 件の `Map` に一致します。

## 8.2.4 `expect.panic` {#panic}

`panic` を書くと、`reducer` が[パニック](../lifecycle/errors.md#panic)を起こすことを期待します。メッセージにその文字列が含まれていれば、テストは成功します。

```kumiki fragment
slot items : List(Text) = []
slot first : Text       = ""

tile FirstBtn = button(text="最初の項目")

reducer pick on=ui.click(FirstBtn) do= first := items[0]

test pick-from-empty =
    reducer-test pick
        given  = {slots: {items: []}, event: {type: ui.click, target: FirstBtn}}
        expect = {panic: "out of range"}
```

- 空の文字列は [E0718](../errors/tests.md#e0718) です。
- `mocks` が無いテストでは、`slots` と `effects` を `panic` と一緒に書けません（[E0717](../errors/tests.md#e0717)）。
- `panic` を書いていないテストで `reducer` がパニックを起こすと、テストは失敗します。

## 8.2.5 `given.mocks` {#mocks}

`mocks` には、`effect` の結果を書きます。結果を受け取る `reducer` も続けて実行し、渡す結果が無くなるまで繰り返します。

```kumiki fragment
type User = {id: Text, name: Text}

slot users : Map(Text, User) = {}

effect load
    cap         = http.get
    in          = Text
    out         = Result(User, HttpError)
    map-request = {url: "/api/users/{id}", params: {"id": $1}, decode: Decoder.Json(User)}

tile LoadBtn = button(text="読み込む")

reducer request on=ui.click(LoadBtn) do= emit load("u1")
reducer loaded  on=load.ok($user, $id) do= users[$id] := $user

test load-fills-users =
    reducer-test request
        given = {
            event: {type: ui.click, target: LoadBtn},
            mocks: {load: ok({id: "u1", name: "Alice"})}
        }
        expect = {slots: {users: {"u1": {id: "u1", name: "Alice"}}}}
```

| 書き方 | 結果 |
|---|---|
| `ok(値)` | 成功する。`Unit` のときは `ok(())` |
| `err(エラー)` | 失敗する |
| `delay(300, ok(値))` | `ok(値)` と同じ。テストは待たない |
| `stream([アイテム, …], ok(()))` | アイテムを順に渡して終わる。`ok(())` の代わりに `err(エラー)` と書くと、渡した後に失敗する |
| `stream([アイテム, …])` | アイテムを順に渡し、終わらない。テストの終わりでも、`effect` は[実行中](../language/effects.md#running) |

- 名前には、プログラムの `effect` か[標準の `effect`](../stdlib/effects.md) を書きます（[E0104](../errors/effects.md#e0104)）。
- 値の型は、`effect` の `out=` に合わせます（[E0201](../errors/types.md#e0201)）。
- `stream(…)` は、`out` が [`Stream`](../http/streams.md) の `effect` にだけ書けます（[E0713](../errors/tests.md#e0713)）。このような `effect` に `ok(())` と書くと、アイテムを渡さずに終わります。
- `mocks` に書いた `effect` は、`expect.effects` に含めません。そこで比べるのは、`mocks` に無い `effect` だけです。
- `err` を受け取る `reducer` が無いと、テストは失敗します。[`app.http`](../http/configuration.md) でそのステータスに指定した `reducer` も、結果を受け取ります。
- `reducer` の実行が 10000 回を超えて続くと、テストは失敗します。

`mocks` があるテストでは、`panic` と一緒に `slots` と `effects` を書けます。比べるのは、最後の `reducer` を実行した後の状態です。取り消されるのは、パニックを起こした `reducer` の変更だけです。

## 8.2.6 条件を満たさない値を書き込むとき {#refinement}

`slot` の[条件](../language/types.md#refinement)を満たさない値を書き込むと、アプリの実行中と同じように、その `reducer` の変更をすべて取り消し、`effect` も発行しません。`expect.slots` には、`given` と同じ値を書きます。

```kumiki fragment
slot rating : Int where between(1, 5) = 5

tile UpBtn = button(text="+1")

reducer up on=ui.click(UpBtn) do= rating := rating + 1

test rating-stays-at-five =
    reducer-test up
        given  = {slots: {rating: 5}, event: {type: ui.click, target: UpBtn}}
        expect = {slots: {rating: 5}}
```
