# 1.2 語彙 {#lexical}

ソースコードは、識別子・リテラル・記号・予約語の並びです。空白とコメントが、その間を区切ります。

## 1.2.1 空白と改行 {#whitespace}

空白・タブ・改行は、語を区切るだけで、それ以外の意味を持ちません。インデントも自由です。次の 2 つは同じ定義です。

```kumiki fragment
fn add(a: Int, b: Int) -> Int = a + b

fn add-again(a: Int, b: Int) -> Int
   = a
     + b
```

## 1.2.2 コメント {#comments}

`#` から行末までがコメントです。複数行をまとめて囲む書き方はありません。

```kumiki fragment
# 行全体のコメント
slot count : Int = 0   # 行末のコメント
```

次の `#` はコメントになりません。

- 文字列の中の `#`（`"#fff"`）
- [セレクタ](./reducers.md#selectors)の `#`。`SaveBtn#new` のように、前後に空白を入れず、後ろに識別子を続けて書いたものです

## 1.2.3 識別子 {#identifiers}

識別子は、定義・引数・フィールドなどの名前です。

```ebnf
identifier ::= [a-zA-Z_] [a-zA-Z0-9_-]*
```

- 長さは 32 文字までです。
- `-` を含められます。`count-1` は 1 つの名前です。引き算は `count - 1` のように空白を入れて書きます。
- [予約語](#reserved-words)は使えません。

先頭の文字の大文字と小文字は、区別して使います。

| 名前の対象 | 先頭の文字 |
|---|---|
| `slot`、`fn`、`fn` の引数、`let`・`for`・パターンで導入する名前 | 小文字または `_`（大文字は [E0130](../errors/expressions.md#e0130)） |
| `type` のバリアント（`Some`、`Loaded` など） | 大文字 |
| `type`、`tile`、`effect`、`reducer`、`app`、`theme`、`motion`、`test` | どちらでもよい |

## 1.2.4 リテラル {#literals}

リテラルは、値をそのまま書いたものです。

| 型 | 書き方 | 例 |
|---|---|---|
| [`Int`](../stdlib/types.md#primitives) | 数字だけで書く整数 | `0` `42` `-1` |
| [`Float`](../stdlib/types.md#primitives) | 小数点の前後に数字がある数 | `1.0` `0.5` `-40.25` |
| [`Text`](../stdlib/types.md#primitives) | `"` で囲んだ文字列 | `"hello"` `""` |
| [`Bool`](../stdlib/types.md#primitives) | `true` または `false` | `true` |
| [`Unit`](../stdlib/types.md#primitives) | `()` | `()` |

`1.` や `.5` は書けません。`1e5` のような指数表記もありません。`Int` のリテラルは -9007199254740991 から 9007199254740991 までです（[E0217](../errors/types.md#e0217)）。

文字列では、次のエスケープを使えます。

| 書き方 | 文字 |
|---|---|
| `\n` | 改行 |
| `\t` | タブ |
| `\r` | 復帰 |
| `\"` | `"` |
| `\\` | `\` |
| `\u{1F600}` | 16 進数で指定した Unicode の文字 |

リスト・レコード・マップ・タプルの書き方は[式](./expressions.md#collections)で、`300ms` のような時間の長さは [`effect` の書式](./effects.md#duration)で定義します。

## 1.2.5 記号 {#symbols}

計算に使う記号（演算子）は次のとおりです。受け取る型と結果の型は[演算子](./expressions.md#operators)で定義します。

| 記号 | 意味 | 例 |
|---|---|---|
| `+` `-` `*` `/` `%` | 加算、減算、乗算、除算、剰余 | `price * 2` |
| `+` | 文字列の連結 | `"Hi, " + name` |
| `-`（前置） | 符号の反転 | `-x` |
| `==` `!=` | 等しい、等しくない | `filter == All` |
| `<` `>` `<=` `>=` | 大小の比較 | `count < 10` |
| `&&` | 両方が真。`&` も同じ意味です | `open && ready` |
| `\|\|` | どちらかが真。`\|` も同じ意味です | `a \|\| b` |
| `!`（前置） | 真偽の反転。`not` も同じ意味です | `!done`、`not done` |

`match` の枝の中では、`|` は次の枝の始まりと区別しにくくなります。「どちらかが真」には `||` を使ってください。

計算以外に使う記号は次のとおりです。

| 記号 | 使う場所 | 詳細 |
|---|---|---|
| `=` | 定義の中身、名前付き引数、レコードのフィールド | 各定義 |
| `:=` | `slot` への代入 | [代入](./reducers.md#assignment) |
| `:` | 型の指定、レコードとマップの項目、props | [型](./types.md)、[props](./tiles.md#props) |
| `->` | `fn` の戻り値の型、`match` の枝、ルート | [`fn`](./functions.md)、[`match`](./expressions.md#match)、[`app`](./app.md) |
| `->>` | リダイレクト | [リダイレクト](../routing/routes.md#redirects) |
| `\|` | ユニオン型のバリアントと、`match` の枝の区切り | [ユニオン型](./types.md#union)、[`match`](./expressions.md#match) |
| `.` | フィールドの参照、メソッドの呼び出し、イベント名と capability の区切り | [式](./expressions.md#access) |
| `( )` | 引数、式のまとまり、タプル | [式](./expressions.md) |
| `{ }` | レコード、マップ、props、文のまとまり | [式](./expressions.md#collections)、[文](./reducers.md#statements) |
| `[ ]` | リスト、位置やキーによる参照 | [式](./expressions.md#collections) |
| `,` | 引数や要素の区切り | — |
| `;` | 1 行に書いた文の区切り | [文](./reducers.md#statements) |
| `#` | セレクタの id | [セレクタ](./reducers.md#selectors) |
| `$` | 渡された値の名前（`$1`、`$el` など） | [位置引数](./expressions.md#positionals) |
| `@` | テーマのトークンの参照（`@colors.primary`） | [トークンの参照](../style/props.md#tokens) |

## 1.2.6 予約語 {#reserved-words}

次の語は、識別子として使えません。

| 予約語 | 用途 | 詳細 |
|---|---|---|
| `type` `slot` `effect` `reducer` `tile` `fn` `app` `test` | 定義の始まり | [定義の種類](./program.md#kinds) |
| `nominal` | 名前で区別する型を作る | [`nominal`](./types.md#nominal) |
| `where` | 型に値の条件を付ける | [条件付きの型](./types.md#refinement) |
| `cap` `in` `out` `policy` `retry` | `effect` の項目。`in` は `tile` の入力、`for`、`let` にも使う | [`effect`](./effects.md)、[`tile`](./tiles.md) |
| `on` `do` | `reducer` の項目 | [`reducer`](./reducers.md) |
| `emit` | `effect` を発行する | [`emit`](./reducers.md#emit) |
| `let` | 値に名前を付ける | [`let` 文](./reducers.md#statements)、[`let` 式](./expressions.md#let) |
| `if` `then` `else` | 条件で分ける | [`if`](./expressions.md#if) |
| `match` `with` | 値の形で分ける | [`match`](./expressions.md#match) |
| `for` | くり返す | [`for` 文](./reducers.md#statements)、[`for` タイル](./tiles.md#control) |
| `when` | 条件を満たすときだけ表示する | [`when` タイル](./tiles.md#control) |
| `true` `false` | 真偽値 | [リテラル](#literals) |
| `now` | 現在の時刻（`Time` 型の値） | [`now`](../stdlib/functions.md#now) |
| `fresh` | 新しい ID を作る（`TodoId.fresh()`） | [ID の生成](../stdlib/functions.md#fresh) |
| `null` | 使えない。書くと [E0235](../errors/types.md#e0235) になる。値が無いことは [`Option`](../stdlib/collections.md#option) で表す | — |
| `self` | 使えない | — |

`true`、`false`、`now`、`null` 以外の予約語は、レコードのフィールド名には使えます（`{type: "a"}`）。

## 1.2.7 大きさの制限 {#limits}

| 対象 | 上限 | 超えたとき |
|---|---|---|
| 識別子の長さ | 32 文字 | [E0000](../errors/program.md#e0000) |
| 1 つの定義の中の、式・型・パターン・タイルの入れ子 | 256 段 | [E0000](../errors/program.md#e0000) |
| 呼び出した `tile` の中身を展開した、画面全体の入れ子 | 256 段 | [E0237](../errors/tiles.md#e0237) |
