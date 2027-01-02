# 1.3 `type` レイヤ {#type}

`type` は、型に名前を付ける定義です。型は、値がとりうる形を決めます。

```kumiki fragment
type TodoId = nominal Text
type Title  = Text where nonempty where len-lt(100)
type Status = Open | Done | Snoozed(Time)
type Todo   = {id: TodoId, title: Title, status: Status}
```

この例は、ID を表す `TodoId`、1 文字以上 100 文字未満の `Title`、3 つの状態をとる `Status`、それらを組み合わせた `Todo` を定義しています。

## 1.3.1 構文 {#syntax}

`type` の書式は次のとおりです（[記法](./program.md#notation)）。

```ebnf
type-def   ::= 'type' identifier type-params? type-tag? '=' type-expr
type-params ::= '(' identifier (',' identifier)* ')'
type-tag   ::= 'tag' '=' text-literal

type-expr  ::= base-type ('where' predicate)*
             | '|'? variant ('|' variant)*
base-type  ::= 'nominal'? atom
atom       ::= type-name
             | type-name '(' type-expr (',' type-expr)* ')'
             | '{' field (',' field)* '}'
field      ::= name ':' type-expr ('=' expr)?
variant    ::= identifier ('(' type-expr (',' type-expr)* ')')?
predicate  ::= identifier ('(' literal (',' literal)* ')')?
```

型の書き方は次の 6 種類です。組み合わせて使えます。

| 書き方 | 型 | 説明 |
|---|---|---|
| `Int`、`Todo` | 名前で指す型 | [組み込み型](../stdlib/types.md)か、プログラムが定義した型 |
| `List(Todo)` | 型引数を渡した型 | [型引数](#parameters) |
| `{id: Int, name: Text}` | レコード型 | [レコード型](#record) |
| `Open \| Done` | ユニオン型 | [ユニオン型](#union) |
| `nominal Text` | 名前で区別する型 | [`nominal`](#nominal) |
| `Int where positive` | 条件付きの型 | [条件付きの型](#refinement) |

`type-tag`（`tag="…"`）とフィールドの `= expr` は、JSON を読むときの指定です。[ユニオン型の JSON](../http/json.md#union)と[フィールドの既定値](../http/json.md#defaults)で定義します。

## 1.3.2 レコード型 {#record}

レコード型は、名前の付いたフィールドの組です。

```kumiki fragment
type Point = {x: Float, y: Float}

slot origin : Point = {x: 0.0, y: 0.0}
```

- 値を作るときは、すべてのフィールドを書きます。足りないと [E0214](../errors/types.md#e0214)、余分なフィールドがあると [E0215](../errors/types.md#e0215) です。
- 省略できるフィールドはありません。値が無い場合があるときは、型を [`Option(T)`](../stdlib/collections.md#option) にします。
- 同じ名前のフィールドは 2 回書けません（[E0008](../errors/program.md#e0008)）。
- `_tag` という名前は使えません（[E0240](../errors/types.md#e0240)）。

## 1.3.3 ユニオン型 {#union}

ユニオン型の値は、並べた**バリアント**のどれか 1 つです。バリアントは名前で、値を一緒に持たせることもできます。

```kumiki fragment
type LoadState = Idle | Loading | Loaded(Text) | Failed(Int, Text)

slot state : LoadState = Idle

fn label(s: LoadState) -> Text
   = match s with
       | Idle            -> "未読み込み"
       | Loading         -> "読み込み中"
       | Loaded(body)    -> body
       | Failed(code, _) -> "エラー " + code.show
```

- 値は、バリアントの名前（`Idle`）か、名前と値（`Loaded("本文")`）で作ります。
- どのバリアントかを調べ、中の値を取り出すには [`match`](./expressions.md#match) を使います。
- バリアントの名前は大文字で始めます。
- 最初のバリアントの前にも `|` を書けるので、バリアントを 1 行ずつ並べられます。バリアントが 1 つのユニオン型には、この `|` が必要です（`type Id = | Only(Int)`）。
- `Int | Text` と書くと、`Int` と `Text` という名前のバリアントになります。「整数か文字列」を表すには `Number(Int) | Word(Text)` のように名前を付けます。
- 1 つのユニオン型に、同じ名前のバリアントは 2 回書けません（[E0008](../errors/program.md#e0008)）。別のユニオン型となら、名前が重なってもかまいません。どちらの値になるかは、値を書いた場所の型で決まります。

## 1.3.4 型引数 {#parameters}

型は引数を受け取れます。引数には、使うときに型を渡します。

```kumiki fragment
type Page(T) = {items: List(T), total: Int}

slot users : Page(Text) = {items: [], total: 0}
```

- 渡す型の数は、宣言した引数の数と同じにします（[E0210](../errors/types.md#e0210)）。
- 引数の名前は、定義の中で、同じ名前のほかの型より優先します。

## 1.3.5 `nominal` {#nominal}

`nominal` は、中身が同じ型を別の型として区別します。単位や ID の取り違えを防ぎます。

```kumiki invalid E0201
type UserId = nominal Text
type PostId = nominal Text

fn author(id: PostId) -> UserId = id
```

`UserId` と `PostId` は、どちらも中身は `Text` ですが、互いに代入も比較もできません。

中身の型との間では、そのまま代入できます。

| 代入 | 可否 |
|---|---|
| `Text` を `UserId` へ、`UserId` を `Text` へ | できる |
| `UserId` を `PostId` へ | できない（[E0201](../errors/types.md#e0201)） |
| `type Admin = nominal UserId` のとき、`Admin` を `UserId` へ | できる |
| `type Admin = nominal UserId` のとき、`UserId` を `Admin` へ | できない（[E0201](../errors/types.md#e0201)） |

`nominal Int` どうしの計算の結果は `Int` です。中身の型になった値は、別の `nominal` へ代入できます。

```kumiki fragment
type Yen   = nominal Int
type Cents = nominal Int

fn to-yen(c: Cents, rate: Int) -> Yen = c * rate
```

## 1.3.6 条件付きの型 {#refinement}

`where` は、型に値の条件を付けます。条件は次の中から選びます。独自の条件は書けません。

| 条件 | 満たす値 | 付けられる型 |
|---|---|---|
| `nonempty` | 1 文字以上の文字列 | `Text` |
| `len-eq(N)` | ちょうど N 文字 | `Text` |
| `len-lt(N)` | N 文字未満 | `Text` |
| `len-gt(N)` | N 文字より長い | `Text` |
| `email` | `local@host` の形で、`host` に `.` を含む | `Text` |
| `url` | `https://kumikijs.dev` のように、スキームとホストを含む URL | `Text` |
| `uuid` | 8-4-4-4-12 桁の 16 進数 | `Text` |
| `regex("…")` | 正規表現が文字列の全体に一致する | `Text` |
| `between(A, B)` | A 以上 B 以下 | `Int` `Float` `Time` |
| `positive` | 0 より大きい | `Int` `Float` `Time` |
| `negative` | 0 より小さい | `Int` `Float` `Time` |
| `one-of(a, b, …)` | 並べた値のどれか | `Text` `Int` `Float` `Time` |

```kumiki fragment
type Percent  = Int where between(0, 100)
type Username = Text where len-gt(2) where regex("[a-z0-9]+")
type Signup   = {name: Username, email: Text where email}
```

- `where` を続けて書くと、すべての条件を満たす値だけを受け付けます。
- 条件は、レコードのフィールドや、リスト・`Option`・バリアントの中の型にも付けられます。
- 型に合わない条件、満たす値が無い条件（`len-lt(0)`）、正しくない正規表現は [E0804](../errors/types.md#e0804) です。

条件は、`reducer` が `slot` に書き込むときに、実行時に検査します。満たさない値を書こうとすると、その `reducer` の変更はすべて取り消されます（[書き込みの確定](./reducers.md#commit)）。入力欄の値については、[入力の検証](../forms/validation.md)を参照してください。

条件は代入の可否には影響しません。`Int` の値は `Percent` の `slot` に書く式として型検査を通り、範囲は実行時に検査されます。次の 2 つは例外です。

- 条件を満たさないリテラルを `slot` に書く文は、コンパイル時に [E0247](../errors/types.md#e0247) になります。
- `slot` の初期値は検査しません。`slot name : Text where nonempty = ""` のように、未入力の状態から始められます。

## 1.3.7 代入できる型 {#assignability}

値は、書いた場所が求める型と同じか、次の規則で代入できる型でなければなりません。合わないと [E0201](../errors/types.md#e0201) です。

| 値の型 | 代入できる型 |
|---|---|
| `Int` | `Float` |
| `T` | `T where …`、`nominal T` |
| `nominal T` | `T` |
| レコード型 | 同じ名前のフィールドを過不足なく持ち、各フィールドの型が代入できるレコード型 |
| ユニオン型 | 値の型のすべてのバリアントを持つユニオン型 |
| `List(A)`、`Option(A)` など | `A` を `B` に代入できるときの `List(B)`、`Option(B)` など |

型の名前が違っても、形が同じなら代入できます。`type A = {x: Int}` の値は `type B = {x: Int}` の `slot` に書けます。区別したいときは [`nominal`](#nominal) を使います。

`Text` と数値の間で、自動の変換はしません。`n.show` や `Int.parse(t)` のように[変換](../stdlib/functions.md#conversion)を書きます。

## 1.3.8 再帰する型 {#recursion}

型は、自分自身をフィールドやバリアントの中で使えます。

```kumiki fragment
type Tree = {label: Text, children: List(Tree)}
```

`type A = A` のように、中身が決まらない定義は [E0009](../errors/types.md#e0009) です。

## 1.3.9 定義できない名前 {#reserved-names}

次の名前の型は、プログラムでは定義できません（[E0231](../errors/types.md#e0231)）。

| 種類 | 名前 |
|---|---|
| [基本の型](../stdlib/types.md#primitives) | `Text` `Int` `Float` `Bool` `Unit` `Bytes` `Time` `File` `EffectId` |
| [型引数を取る型](../stdlib/types.md#generics) | `List` `Map` `Set` `Option` `Result` `Tuple` `Stream` |
| [ランタイムが値を作る型](../stdlib/types.md#domain) | `Route` `PanicInfo` `RouteErrorInfo` `HttpError` `HttpResponse` `HttpStatus` `HttpBody` `ServerEvent` `SocketError` `Decoder` `IndexRange` `Duration` `FormValue` |

[標準ライブラリのほかの型](../stdlib/types.md#domain)（`Email` `Url` `Uuid` `FormData`）と同じ名前の型は、定義できます。プログラムの定義が優先します。
