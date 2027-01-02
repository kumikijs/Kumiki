# 8.4 `tile-test` {#tile-test}

`tile-test` は、`tile` が表示する要素を、期待する要素と比べます。

```kumiki fragment
slot count : Int = 0

tile AddBtn  = button(text="+1")
tile Counter = column(heading("回数: " + count.show), AddBtn)

test counter-shows-the-count =
    tile-test Counter
        given  = {slots: {count: 5}}
        expect = column(heading("回数: 5"), button(text="+1"))
```

## 8.4.1 構文 {#syntax}

`tile-test` の書式は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
tile-test  ::= 'tile-test' identifier
               'given'  '=' '{' (given-part (',' given-part)*)? '}'
               'expect' '=' tile-expr

given-part ::= 'slots' ':' record | 'in' ':' expr
             | 'running' ':' '[' (running (',' running)*)? ']'
             | 'time' ':' expr | 'random' ':' expr | 'fresh' ':' expr
running    ::= identifier ('(' expr? ')')?
```

| 項目 | 意味 |
|---|---|
| `given.slots` | [`slot` の値](./tests.md#slots) |
| `given.running` | [実行中のリクエスト](./tests.md#running) |
| `given.in` | `in=` を宣言した `tile` に渡す値 |
| `given.time`、`given.random`、`given.fresh` | [`now`、`random()`、`fresh()` の値](./tests.md#environment) |
| `expect` | 期待する要素。プログラムの `tile` も書ける |

- テストできるのは、プログラムで定義した `tile` です。組み込みの要素は [E0105](../errors/tiles.md#e0105) です。
- `given.in` は、`in=` を宣言した `tile` では必須です。宣言していない `tile` には書けません（[E0213](../errors/expressions.md#e0213)）。

```kumiki fragment
tile Greeting in=Text = heading("こんにちは、" + $1)

test greeting-shows-the-name =
    tile-test Greeting
        given  = {in: "Ada"}
        expect = heading("こんにちは、Ada")
```

## 8.4.2 比べるもの {#compare}

要素の種類、並び順、期待する要素に書いた名前付き引数を比べます。期待する要素に書いていない引数は比べません。たとえば `input(value="x")` は、`placeholder` が何であっても一致します。

次のものは比べません。

| 比べないもの | 例 |
|---|---|
| `{ }` の中に書いたもの | `column(…) {pad: "sm"}` |
| イベントハンドラ | `onClick=add` |
| `key`、`bind`、`prefetch` | `input(bind=draft)` |

prop を比べるには、`button(text="保存", disabled=true)` のように、名前付き引数で書きます。

次の引数は、期待する要素で省略すると、表の値として比べます。

| 要素 | 省略したときの値 |
|---|---|
| `text` `heading` `button` `label` `link` `markdown` `code` `editable` | `text: ""` |
| `link` | `to: ""` |
| `image` | `src: ""` |
| `icon` | `name: ""` |
| `check` `switch` | チェックなし |
| `select` | `options: []` |
| `list` | `ordered: false` |
| `details` | `summary: ""` |
| `error` | `field: ""` |
| `modal` `drawer` `popover` | `open: true` |

## 8.4.3 パニック {#panic}

`tile` が[パニック](../lifecycle/errors.md#panic)を起こすと、テストは失敗します。中で使っている `tile` の [`error-boundary`](../lifecycle/errors.md#error-boundary) がパニックを受け取ったときは失敗せず、代わりに表示した `tile` を比べます。
