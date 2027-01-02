# 1.9 式 {#expressions}

式は、値を表します。`slot` の初期値、`reducer` の代入の右辺、`tile` に渡す値、`fn` の本体などに書きます。

```ebnf
expr     ::= literal | identifier | record | map | list | tuple
           | expr '.' name                                   ; フィールド、メソッド
           | expr '.' name '(' (arg (',' arg)*)? ')'         ; メソッドの呼び出し
           | expr '[' expr ']'                               ; 位置やキーで参照
           | identifier '(' (arg (',' arg)*)? ')'            ; fn の呼び出し、バリアント
           | expr operator expr | ('-' | '!' | 'not') expr
           | 'if' expr 'then' expr 'else' expr
           | 'match' expr 'with' ('|' pattern '->' expr)+
           | 'let' identifier '=' expr 'in' expr
           | '(' expr ')'
arg      ::= expr | name '=' expr

record   ::= '{' (field (',' field)*)? '}'
field    ::= name (':' | '=') expr | name
map      ::= '{' (key ':' expr (',' key ':' expr)*)? '}'
key      ::= text-literal | number-literal | bool-literal | '(' expr ')'
list     ::= '[' (expr (',' expr)*)? ']'
tuple    ::= '(' expr (',' expr)+ ')'
```

## 1.9.1 値をまとめる書き方 {#collections}

| 書き方 | 型 | 説明 |
|---|---|---|
| `[1, 2, 3]` | `List(Int)` | [リスト](../stdlib/collections.md#list)。`[]` は空のリスト |
| `{name: "Ann", age: 30}` | `{name: Text, age: Int}` | [レコード](./types.md#record)。`name = "Ann"` とも書ける |
| `{name, age}` | `{name: Text, age: Int}` | `{name: name, age: age}` の省略形 |
| `{"a": 1, "b": 2}` | `Map(Text, Int)` | [マップ](../stdlib/collections.md#map)。`{}` は空のマップ |
| `{(key): 1}` | `Map(Text, Int)` | 変数の値をキーにしたマップ |
| `(1, "a")` | `Tuple(Int, Text)` | [タプル](../stdlib/collections.md#tuple) |
| `Some(1)`、`None` | `Option(Int)` | [バリアント](./types.md#union) |

`{ }` は、最初のキーが名前ならレコード、それ以外（文字列、数値、`(key)`、`true`、`false`）ならマップです。

集合は、リストから `["a", "b"].to-set` で作ります。

## 1.9.2 参照と呼び出し {#access}

| 書き方 | 値 | 参照先が無いとき |
|---|---|---|
| `user.name` | レコードのフィールド | [E0108](../errors/expressions.md#e0108) |
| `title.trim`、`title.trim()` | 引数のないメソッドの結果。括弧は省略できる | [E0108](../errors/expressions.md#e0108) |
| `title.starts-with("a")` | 引数のあるメソッドの結果 | [E0108](../errors/expressions.md#e0108) |
| `todos[id]` | `Map` のキー `id` の値 | 実行時に[パニック](../lifecycle/errors.md#panic)になる。`todos.get(id)` は `Option` を返す |
| `items[0]` | `List` の 0 から数えた位置の要素 | 実行時に[パニック](../lifecycle/errors.md#panic)になる。`items.get(0)` は `Option` を返す |
| `double(2)` | [`fn`](./functions.md) か[組み込み関数](../stdlib/functions.md)の結果 | [E0116](../errors/expressions.md#e0116) |

使えるメソッドは、型ごとに[標準ライブラリ](../stdlib/collections.md)で定義します。

レコードの一部を変えた新しい値は、`.copy` で作ります。元の値は変わりません。

```kumiki fragment
type User = {name: Text, age: Int}

fn birthday(user: User) -> User = user.copy(age=user.age + 1)
```

## 1.9.3 演算子 {#operators}

演算子は、優先順位の高い順に次のとおりです。同じ優先順位の演算子は、左から計算します。

| 優先順位 | 演算子 | 受け取る型 | 結果の型 |
|---|---|---|---|
| 1 | `.` `[ ]` `( )` | — | — |
| 2 | 前置の `-` | `Int`、`Float` | 同じ型 |
| 2 | 前置の `!` `not` | `Bool` | `Bool` |
| 3 | `*` `%` | `Int`、`Float` | 両方 `Int` なら `Int`、それ以外は `Float` |
| 3 | `/` | `Int`、`Float` | 必ず `Float` |
| 4 | `+` `-` | `Int`、`Float` | 両方 `Int` なら `Int`、それ以外は `Float` |
| 4 | `+` | 片方が `Text` | `Text` |
| 5 | `<` `>` `<=` `>=` | 両方数値、両方 `Text`、両方 `Time` | `Bool` |
| 5 | `==` `!=` | 何でもよい | `Bool` |
| 6 | `&&` `&` | `Bool` | `Bool` |
| 7 | `\|\|` `\|` | `Bool` | `Bool` |

型が合わないと [E0201](../errors/types.md#e0201) です。

- **負号**: 数値の直前の `-` は、数値の一部です。`-5.abs` は `(-5).abs` です。数値でないものの前では演算子になり、`-x.abs` は `-(x.abs)` です。
- **割り算**: `5 / 2` は `2.5` です。整数にするには、`(5 / 2).to-int` のように[丸めるメソッド](../stdlib/values.md#numbers)を使います。0 で割ると `Infinity` か `NaN` になり、パニックにはなりません。
- **剰余**: `a % b` の符号は `a` と同じです。`-5 % 3` は `-2` です。
- **文字列の連結**: `"残り " + count` のように、`Text` でないほうは [`.show`](../stdlib/values.md#show) と同じ文字列になります。
- **等しさ**: 値の中身で比べます。リスト、レコード、バリアントも、中身がすべて等しければ等しくなります。`NaN` は何とも等しくなく、`NaN` 自身とも等しくありません。
- **`Set` の比較**: 同じ要素を持つ `Set` は等しくなります。`picked == []` のように、`Set` と比べるリストのリテラルは `Set` として読みます。ほかの `List` は、[`to-set`](../stdlib/collections.md#list) で `Set` にして比べます（[E0201](../errors/types.md#e0201)）。
- **`nominal` の比較**: 名前が違う [`nominal`](./types.md#nominal) どうしは比べられません（[E0201](../errors/types.md#e0201)）。
- **論理演算**: `a && b` は `a` が `false` のとき、`a || b` は `a` が `true` のとき、`b` を計算しません。

`Time` の足し算と引き算には、[`plus` と `diff`](../stdlib/values.md#time) を使います。

## 1.9.4 `if` {#if}

`if` は、条件で値を選びます。条件は `Bool` です。`else` は省略できません。

```kumiki fragment
fn sign(n: Int) -> Text = if n > 0 then "正" else if n < 0 then "負" else "ゼロ"
```

どの分岐の値も、式を書いた場所の型に[代入できる型](./types.md#assignability)でなければなりません。

### 型の統合 {#joined}

`let` のように型の宣言が無い場所では、分岐の型を 1 つにまとめます。`match` の分岐、リストの要素、マップのキーと値も、同じようにまとめます。

| 型 | まとめた型 |
|---|---|
| `Int` と `Float` | `Float` |
| 元の型が同じ [`nominal`](./types.md#nominal) の型 | 元の型 |
| `None` と `Some(1)` | `Option(Int)` |
| [ユニオン型](./types.md#union)とそのバリアント、または同じユニオン型のバリアント | そのユニオン型 |
| [`Set`](../stdlib/collections.md#set) と、`["a"]` のようなリスト | その `Set` |
| フィールドが同じレコード、または同じ種類のコレクション | 中の型をそれぞれまとめたレコードかコレクション |

まとめられない型は [E0201](../errors/types.md#e0201) です。[`map-request`](./effects.md#map-request) のリクエストと、[組み込みの要素](../stdlib/elements.md)の props と中身の 3 か所では、分岐や要素の型が違ってもかまいません。

```kumiki fragment
slot count : Int = 0

tile Count = text(if count > 0 then count else "なし")
```

## 1.9.5 `match` {#match}

`match` は、値に合う最初の分岐を選びます。

```kumiki fragment
type Shape = Circle(Float) | Rect(Float, Float) | Empty

fn area(shape: Shape) -> Float
   = match shape with
       | Circle(r)  -> 3.14 * r * r
       | Rect(w, h) -> w * h
       | Empty      -> 0.0
```

すべての値に合う分岐が必要です。足りないと [E0227](../errors/expressions.md#e0227) です。

### パターン {#patterns}

分岐の `|` と `->` の間に、次のどれかを書きます。

| パターン | 合う値 | 例 |
|---|---|---|
| バリアント | その名前のバリアント。括弧の中の名前で、持っている値を読む | `Some(x)`、`Rect(w, _)`、`Empty` |
| タプル | それぞれの要素がパターンに合うタプル | `(Some(a), None)` |
| 小文字で始まる名前 | すべての値。その名前で値を読む | `other` |
| `_` | すべての値 | `_` |

- 括弧の中の名前の数は、バリアントが持つ値の数と同じにします（[E0207](../errors/expressions.md#e0207)）。読まない値は `_` と書きます。
- バリアントの括弧の中に書けるのは、名前と `_` だけです。中の値をさらに分けるときは、`match` を重ねます。
- 文字列・数値・真偽値は、パターンに書けません。`if` で分けます。

分岐の中の `match` は、後に続く分岐をすべて自分の分岐として読みます。外側の `match` に分岐が続くときは、内側の `match` を括弧で囲みます。分岐が文の内側の `match` は `{ }` で囲み、分岐が `tile` のものは別の `tile` に移します。

```kumiki fragment
fn label(value: Option(Option(Int))) -> Text
   = match value with
       | Some(inner) -> (match inner with
                           | Some(n) -> n.show
                           | None    -> "空")
       | None        -> "なし"
```

`reducer` の[文](./reducers.md#statements)と [`tile`](./tiles.md#control) の `match` は、合う分岐が無い値があっても動きます。無い値は [W0232](../errors/expressions.md#w0232) で警告されます。意図して省くときは、最後に `| _ -> ()` を書きます。

## 1.9.6 `let` {#let}

`let 名前 = 値 in 式` は、式の中で使う名前を付けます。全体の値は、`in` の後の式の値です。

```kumiki fragment
fn price-label(price: Int, count: Int) -> Text
   = let total = price * count in
     if total > 10000 then total.show + " 円（送料無料）" else total.show + " 円"
```

- 名前を読めるのは、`in` の後の式の中だけです。
- 外側と同じ名前を付けると、`in` の後では内側の値になります。
- `let` は `in` の後にも重ねて書けます。

## 1.9.7 位置引数と要素ごとの式 {#positionals}

`$` で始まる名前は、その場所に渡された値です。

| 場所 | 名前 | 値 |
|---|---|---|
| `in=` を付けた [`tile`](./tiles.md#input) | `$1` | 渡された値 |
| `effect` の [`map-request`](./effects.md#map-request)、`latest-per-key`、`share` | `$1` | `emit` で渡された値 |
| `fn` | `$1`、`$2`、… | 1 番目、2 番目、…の引数 |
| `reducer` | `$event` など | [イベントの値](./reducers.md#payload) |
| 要素ごとの式 | `$1`、`$2` | メソッドが渡す値 |

ほかの場所で使うと [E0103](../errors/expressions.md#e0103) です。

`map` や `filter` などのメソッドには、要素ごとに計算する式をそのまま引数に書きます。式の中の `$1` と `$2` が、計算する要素です。

```kumiki fragment
fn doubled(ns: List(Int)) -> List(Int)                = ns.map($1 * 2)
fn total(ns: List(Int)) -> Int                        = ns.fold(0, $1 + $2)
fn cheap(prices: Map(Text, Int)) -> Map(Text, Int)    = prices.filter($2 < 1000)
fn names(prices: Map(Text, Int)) -> List(Text)        = prices.entries.sort-by($2).map($1)
```

- 何が `$1` と `$2` になるかは、[メソッドごとに決まっています](../stdlib/collections.md#element-expressions)。
- `fn` の名前だけを書くこともできます（[メソッドに渡す](./functions.md#passing)）。
- 要素ごとの式の中にさらに要素ごとの式を書くと、内側の `$1` は内側の要素です。外側の要素は `let` で名前を付けて読みます。

```kumiki fragment
fn scaled(rows: List(List(Int))) -> List(List(Int))
   = rows.map(let row = $1 in row.map($1 * row.length))
```

無名関数（ラムダ式）はありません。
