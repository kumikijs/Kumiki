# 1.8 `fn` レイヤ {#fn}

`fn` は、引数から値を計算する関数を定義します。`tile`、`reducer`、`effect` の `map-request`、ほかの `fn` など、[式](./expressions.md)を書ける場所ならどこからでも呼び出せます。

```kumiki fragment
type Todo   = {text: Text, done: Bool}
type Filter = All | Active | Done

slot todos  : List(Todo) = []
slot filter : Filter     = All

fn visible(todos: List(Todo), filter: Filter) -> List(Todo)
   = match filter with
       | All    -> todos
       | Active -> todos.filter(not $1.done)
       | Done   -> todos.filter($1.done)

tile TodoList = column(for todo in visible(todos, filter) text(todo.text))
```

この例の `visible` は、`filter` に合う `todos` だけを返します。

## 1.8.1 構文 {#syntax}

`fn` の書式は次のとおりです（[記法](./program.md#notation)）。

```ebnf
fn-def ::= 'fn' identifier '(' (param (',' param)*)? ')' ('->' type-expr)? '=' expr
param  ::= identifier ':' type-expr
```

| 部分 | 必須 | 意味 |
|---|---|---|
| `param` | 任意 | 引数の名前と型。同じ名前は 2 回書けない（[E0008](../errors/program.md#e0008)） |
| `-> type-expr` | 任意 | 結果の型。省略すると、本体の式の型になる |
| `= expr` | 必須 | 結果を計算する式 |

呼び出すときは、宣言した順に引数を渡します。数が違うと [E0213](../errors/expressions.md#e0213)、型が合わないと [E0201](../errors/types.md#e0201) です。

## 1.8.2 本体に書けるもの {#body}

`fn` の結果は、渡された引数だけで決まります。

| 書けるもの | 書けないもの |
|---|---|
| 引数、リテラル、ほかの `fn` の呼び出し | `slot` を読む式と、[`effect` が実行中かどうか](./effects.md#running)を調べる式（[E0305](../errors/expressions.md#e0305)）。値は引数で受け取る |
| [組み込み関数](../stdlib/functions.md)（`now`、`random` など）と `route` | `emit`（[E0305](../errors/expressions.md#e0305)） |
| `if`、`match`、`let … in` | 自分自身の呼び出し。ほかの `fn` を通して自分に戻る場合も含む（[E0006](../errors/program.md#e0006)） |

繰り返しの計算には、再帰の代わりに [`List` などのメソッド](../stdlib/collections.md)を使います。

```kumiki fragment
type Item = {price: Int, count: Int}

fn total(items: List(Item)) -> Int = items.fold(0, $1 + $2.price * $2.count)
```

## 1.8.3 メソッドに渡す {#passing}

`map` や `filter` のように、要素ごとの計算を受け取るメソッドには、`fn` の名前をそのまま渡せます。

```kumiki fragment
fn double(n: Int) -> Int = n * 2

fn doubled(ns: List(Int)) -> List(Int) = ns.map(double)
```

`ns.map(double)` は `ns.map(double($1))` と同じです。引数がほかにもあるときは、[要素ごとの式](./expressions.md#positionals)で `ns.map(scale($1, 3))` のように書きます。

ほかの場所では、`fn` の名前だけを書くことはできません（[E0127](../errors/expressions.md#e0127)）。`slot` に入れたり、ほかの `fn` に渡したりすることもできません。

## 1.8.4 同じ名前の組み込み関数 {#shadowing}

`random` や `fmt` などの[組み込み関数](../stdlib/functions.md)と同じ名前の `fn` を定義すると、`名前(…)` はプログラムの `fn` を呼び出します。

`let` や引数の名前が `fn` と同じでも、`名前(…)` は `fn` の呼び出しです。括弧の無い名前は、`let` や引数の値です。
