# 11.4 名前と式 {#expressions}

存在しない名前、[式](../language/expressions.md)、[`match`](../language/expressions.md#match)、[`fn`](../language/functions.md) に関するエラーです。

## E0103 `undef-ref` `undef-slot` {#e0103}

書かれた場所に、その名前がありません。`:=` の左辺にあるときの種類は `undef-slot` です。

```kumiki invalid E0103
slot count : Int = 0

tile Total = text((cuont + 1).show)
```

**直し方**: 次の原因を確かめます。

- 綴りが違う。
- 引き算を空白なしで書いている。`count-1` は 1 つの名前です。`count - 1` と書きます。
- その名前が、`for` の中のような[狭い範囲](../language/reducers.md#scope)だけで使えるものである。
- その名前が `effect` のものである。式で調べられるのは、[実行中かどうか](../language/effects.md#running)だけです。`名前.running` と書きます。
- [`in=`](../language/tiles.md#input) の無い `tile` で `$1` を使っている。または、[`$1` しか無い場所](../stdlib/collections.md#element-expressions)で `$2` を使っている。

## E0108 `undef-member` {#e0108}

値の型に、このフィールドやメソッドがありません。`out` が [`Stream`](../http/streams.md) でない `effect` の `.item` も、このエラーです。

```kumiki invalid E0108
slot names : List(Text) = []

tile Count = text(names.size.show)
```

**直し方**: 型にあるものを使います。一覧は[コレクション](../stdlib/collections.md)と[値](../stdlib/values.md)にあります。たとえば、`List` には `.length`、`Map` と `Set` には `.size` があります。フィールドは `( )` を付けずに読みます。

## E0116 `undef-call` `undef-variant` `undef-qualifier` {#e0116}

次のものがありません。

| 種類 | 存在しないもの |
|---|---|
| `undef-call` | 呼び出している関数 |
| `undef-variant` | バリアント。大文字で始まる名前はバリアントと見なされる |
| `undef-qualifier` | `Tiem.parse(t)` の `Tiem` のような、`.` の前の名前 |

```kumiki invalid E0116
slot total : Float = 0.0

tile Total = text(formt("{0} yen", total.show))
```

**直し方**: 綴りを直すか、[`fn`](../language/functions.md) やバリアントを定義します。定義しなくても使える関数は[関数](../stdlib/functions.md)にあります。

## E0122 `duplicate-pattern-bind` {#e0122}

1 つのパターンで、2 つの値に同じ名前を付けています。

```kumiki invalid E0122
type Shape = Box(Int, Int) | Dot

fn area(s: Shape) -> Int = match s with | Box(a, a) -> a * a | Dot -> 0
```

**直し方**: 違う名前を付けます。使わない値には `_` と書きます。

## E0127 `fn-as-value` {#e0127}

値を書く場所に、`fn` の名前が `( )` なしで書かれています。

```kumiki invalid E0127
fn greeting() -> Text = "Hello"

tile Title = text(greeting)
```

**直し方**: `greeting()` のように呼び出します。名前だけを書けるのは、`.map` のように[要素ごとの式](../language/functions.md#passing)を受け取るメソッドの引数だけです。

## E0130 `capitalised-bind` {#e0130}

パターンやイベントで値に付ける名前が、大文字で始まっています。バリアントのように見えますが、どの値にも当てはまります。

```kumiki invalid E0130
type Color = Red | Blue
type Paint = Wrap(Color) | Bare

fn is-red(p: Paint) -> Bool = match p with | Wrap(Red) -> true | Bare -> false
```

**直し方**: 小文字の名前を付けてから比べます。この例では `Wrap(c) -> c == Red` です。

## E0207 `pat-arity-mismatch` {#e0207}

パターンの要素の数が、値と違います。

```kumiki invalid E0207
fn first(pair: Tuple(Int, Int)) -> Int = match pair with | (a, b, c) -> a
```

**直し方**: バリアントや `Tuple` が持つ値の数だけ名前を書きます。使わないものは `_` と書きます。

## E0208 `pat-type-mismatch` {#e0208}

`Int` に対するバリアントのパターンのように、値の型に決して当てはまらないパターンです。

```kumiki invalid E0208
fn read(n: Int) -> Int = match n with | Some(x) -> x | _ -> 0
```

**直し方**: 値の型に合う[パターン](../language/expressions.md#patterns)を書きます。

## E0209 `pat-unknown-variant` {#e0209}

パターンにあるバリアントが、ユニオン型にありません。外側の `match` のつもりで書いた分岐のこともあります。内側の `match` は、後ろに書いた分岐をすべて自分のものにします。このときは、メッセージに両方の `match` が示されます。

```kumiki invalid E0209
type Status = Idle | Busy

fn label(s: Status) -> Text = match s with | Idle -> "idle" | Bsy -> "busy" | _ -> ""
```

**直し方**: 綴りを直すか、ユニオン型にバリアントを追加します。外側の `match` の分岐であれば、[W0219](#w0219) と同じように内側の `match` を区切ります。

## E0213 `call-arity-mismatch` {#e0213}

関数、メソッド、`emit`、モックに渡す引数の数が違います。引数は省略できません。

```kumiki invalid E0213
fn add(a: Int, b: Int) -> Int = a + b

slot total : Int = add(1)
```

**直し方**: すべての引数を書きます。`in=Unit` の `effect` は、`emit reload()` のように引数なしで `emit` します。

## E0218 `for-over-non-list` {#e0218}

`for` で、`List` ではないものを繰り返しています。

```kumiki invalid E0218
slot scores : Map(Text, Int) = {}

tile Board = column(for name in scores text(name))
```

**直し方**: `List` にします。

| 型 | 書き方 |
|---|---|
| `Map` | `.keys`、`.values`、`.entries` |
| `Set` | `.to-list` |
| `Option(List(T))` | `.get-or([])` |
| `Text` | `.split(",")` |

## E0227 `non-exhaustive-match` {#e0227}

値を返す `match` に、一部の値のための分岐がありません。足りない値はメッセージに示されます。

```kumiki invalid E0227
type Status = Idle | Busy | Broken

fn label(s: Status) -> Text = match s with | Idle -> "idle" | Busy -> "busy"
```

**直し方**: 分岐を追加するか、最後に `| _ -> …` を書きます。分岐の中に書いた `match` は、その後ろの分岐をすべて自分のものにします。内側の `match` を `( )` で囲むと、そこで終わります。

## E0232 `index-into-set` {#e0232}

`Set` を `[ ]` で読んでいます。

```kumiki invalid E0232
slot tags : Set(Text) = {}

fn tagged(all: Set(Text), t: Text) -> Bool = all[t]
```

**直し方**: 値が入っているかは、`all.has(t)` のように [`.has`](../stdlib/collections.md#set) で調べます。

## E0238 `unindexable-read` {#e0238}

`List` でも `Map` でもない値を `[ ]` で読んでいます。

```kumiki invalid E0238
fn first(t: Text) -> Text = t[0]
```

**直し方**: フィールドは `.名前`、`Option` の値は [`.get-or`](../stdlib/collections.md#option)、`Text` の一部は [`.slice`](../stdlib/values.md#text) で読みます。

## E0246 `untyped-fold-init` {#e0246}

[`.fold`](../stdlib/collections.md#list) の初期値が `{}` で、`Map`、`Set`、レコードのどれなのかが決まりません。

```kumiki invalid E0246
slot numbers : List(Int) = [3, 12]

tile Count = text(numbers.fold({}, if $2 > 9 then $1.remove($2) else $1).size.show)
```

**直し方**: 型の決まった値から始めます。たとえば、`fn empty() -> Set(Int) = {}` を定義して `empty()` と書きます。

## E0305 `fn-impurity` {#e0305}

`fn` が `slot` を読んでいるか、[`effect` が実行中かどうか](../language/effects.md#running)を調べています。または、`reducer` の外に `emit` が書かれています。

```kumiki invalid E0305
slot rate : Float = 1.1

fn taxed(price: Float) -> Float = price * rate
```

**直し方**: `fn taxed(price: Float, rate: Float)` のように、値を引数で渡します。`emit` は [`reducer`](../language/reducers.md) に移します。

## E0801 `undef-method` {#e0801}

どの型にも無いメソッドを呼んでいます。ほかの型にだけあるメソッドは [E0108](#e0108) になります。

```kumiki invalid E0801
slot names : List(Text) = []

fn pick(names: List(Text)) -> List(Text) = names.fitler($1 != "")
```

**直し方**: メッセージが示すメソッドか、[コレクション](../stdlib/collections.md)や[値](../stdlib/values.md)にあるメソッドを書きます。`.toUpperCase()` が `.upper` であるように、[ほかの言語と名前の違うメソッド](../tools/fix.md#other-names)があります。

## E0802 `unimplemented-function` {#e0802}

この形では使えない関数です。

- レコードやユニオン型のように、文字列から読み取れない型の `T.parse(text)`
- `Text` ではない型の `T.fresh()`
- `trace`

```kumiki invalid E0802
type Point = {x: Int, y: Int}

fn read(t: Text) -> Option(Point) = Point.parse(t)
```

**直し方**: `Int.parse` などで部分ごとに読み取り、`fn` で値を組み立てます。JSON は [`Point.from-json(t)`](../stdlib/functions.md#from-json) で読みます。id は `nominal Text` として定義します。

## W0214 `fmt-placeholder-argument-mismatch` {#w0214}

[`fmt`](../stdlib/functions.md#fmt) の文字列と引数が対応していません。引数の無い `{n}` はそのまま表示され、`{n}` の無い引数は表示されません。

```kumiki invalid W0214
slot name : Text = "Ann"

tile Hello = text(fmt("Hello, {0} ({1})", name))
```

**直し方**: `{0}` から始まる番号ごとに、引数を 1 つ書きます。

## W0219 `unreachable-nested-arm` {#w0219}

決して使われない分岐があります。その分岐は内側の `match` のもので、内側の `match` は、それより上の分岐ですべての値を受け取っています。

```kumiki invalid E0227 W0219
type Color = Red | Green
type Size  = Small | Large

fn price(c: Color, s: Size) -> Int =
    match c with
      | Red -> match s with
                 | Small -> 1
                 | Large -> 2
      | _   -> 3
```

**直し方**: 内側の `match` を `( )` で囲みます。分岐が文であれば `{ }` で囲み、`tile` であれば別の `tile` に移します。その後ろの分岐は、外側の `match` のものになります。[`kumiki fix app.kumiki W0219`](../tools/fix.md#codes) が括弧を書きます。

## W0232 `partial-match` {#w0232}

[文](../language/reducers.md#statements)か [`tile`](../language/tiles.md#control) の `match` に、一部の値のための分岐がありません。その値のときは、何もしないか、何も表示しません。足りない値はメッセージに示されます。

```kumiki invalid W0232
type Status = Idle | Busy | Failed(Text)

slot status : Status = Idle

tile Label = match status with | Idle -> text("待機中") | Busy -> text("処理中")
```

**直し方**: 分岐を追加します。何もしない、何も表示しない値には、`| Failed(_) -> ()` のように `()` を書きます。残りの値をまとめるときは `| _ -> ()` です。[`kumiki fix app.kumiki W0232`](../tools/fix.md#codes) は、足りない分岐を `()` で追加します。中身はその後で書きます。

## W0237 `unknown-time-token` {#w0237}

[`format`](../stdlib/values.md#time-format) の書式に、時刻のどの部分も表さない文字があります。その文字はそのまま表示されます。

```kumiki invalid W0237
slot due : Time = now

tile Due = text(due.format("YYYY-MM-DD"))
```

**直し方**: `"yyyy-MM-dd"` のように、[決まった書き方](../stdlib/values.md#time-format)を使います。ほかの文は `"Due " + due.format("MM/dd")` のように `+` でつなぎます。月や曜日の名前と、12 時間制の時刻を表す書き方はありません。
