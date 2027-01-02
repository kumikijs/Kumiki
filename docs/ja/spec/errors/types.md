# 11.3 型と値 {#types}

[型](../language/types.md)と、型に合わない値に関するエラーです。

## E0009 `type-cycle` {#e0009}

`type` が、直接またはほかの名前を通じて、自分自身として定義されています。

```kumiki invalid E0009
type A = B
type B = A
```

**直し方**: どれかを別の型で定義します。レコード、ユニオン型、コンテナの中でなら、`type Tree = {children: List(Tree)}` のように自分の名前を使えます。

## E0117 `undef-type` {#e0117}

この名前の型がありません。

```kumiki invalid E0117
slot user : Optoin(Text) = None
```

**直し方**: 綴りを直すか、[`type`](../language/types.md) を定義します。`String` は、Kumiki では [`Text`](../tools/fix.md#other-names) です。定義しなくても使える型は、[型の一覧](../stdlib/types.md)にあります。

## E0201 `type-mismatch` {#e0201}

値の型が、その場所に必要な型と違います。よくある場所は次のとおりです。

| 場所 | 必要な型 |
|---|---|
| `slot` の初期値、`:=` の右辺、引数、フィールド | 宣言した型 |
| `+` `-` `*` `/` `%` `<` `>` など | 数値か、[演算子](../language/expressions.md#operators)の表にある型 |
| `&&`、`\|\|`、`!`、`if` と `when` の条件、`invariant` | `Bool` |
| props | [props](../stdlib/props.md) の表にある型 |
| `==` と `!=` の両辺 | 片方が `Set` のとき、または両方が `nominal` のときは、同じ型 |
| 型の宣言が無い場所の、`if` と `match` の分岐、リストの要素 | それより前にあるものと[まとめられる型](../language/expressions.md#joined) |

```kumiki invalid E0201
slot count : Int = "0"
```

**直し方**: 必要な型の値を書くか、宣言した型を変えます。数値は [`.show`](../stdlib/values.md#show) で文字列に、文字列は [`.parse-int`](../stdlib/values.md#text) で数値になります。`Option` の中の値は、[`.get-or`](../stdlib/collections.md#option) か [`match`](../language/expressions.md#match) で取り出します。

## E0202 `emit-arg-type-mismatch` {#e0202}

`emit` の引数の型が、`effect` の `in` の型と違います。

```kumiki invalid E0202
tile GoBtn = button(text="About")

reducer go on=ui.click(GoBtn) do= emit navigate("/about")
```

**直し方**: `in` の型の値を渡します。標準の `effect` の `in` は[標準の `effect`](../stdlib/effects.md) にあります。`navigate` に渡すのは `{path: "/about"}` です。

## E0204 `effect-id-misuse` {#e0204}

[`EffectId`](../stdlib/types.md#effect-id) や `Decoder` に、できない操作をしています。たとえば、文字列として表示する、`<` で比べる、足すといった操作です。

```kumiki invalid E0204
slot running : EffectId = EffectId.none

tile Status = text(running)
```

**直し方**: `EffectId` にできるのは、`slot` に入れること、`==` と `!=` で比べること、`http.cancel` の `effect` に渡すことだけです。

## E0210 `type-arity-mismatch` {#e0210}

型に渡す型引数の数が違います。

```kumiki invalid E0210
slot ages : Map(Int) = {}
```

**直し方**: 型が取る数だけ書きます。この例では `Map(Text, Int)` です。`type` の型引数そのものには、型引数を書けません。

## E0214 `missing-record-field` {#e0214}

レコードに、型にあるフィールドが足りません。

```kumiki invalid E0214
type User = {name: Text, email: Option(Text)}

slot user : User = {name: "Ann"}
```

**直し方**: すべてのフィールドを書きます。値が無いことのあるフィールドは `Option` にし、`email: None` のように書きます。

## E0215 `unknown-record-field` {#e0215}

レコードに、型に無いフィールドがあります。[`.copy`](../language/types.md#record) の引数や、ケイパビリティごとにフィールドが決まっている [`map-request`](../stdlib/capabilities.md#requests) も、同じように検査されます。

```kumiki invalid E0215
type Point = {x: Int, y: Int}

slot origin : Point = {x: 0, y: 0, z: 0}
```

**直し方**: フィールドの名前を直すか、削除するか、型に追加します。

## E0216 `unknown-variant` {#e0216}

ユニオン型に、このバリアントがありません。

```kumiki invalid E0216
type Status = Idle | Busy

slot status : Status = Ready
```

**直し方**: ユニオン型にあるバリアントを書くか、このバリアントを型に追加します。

## E0217 `int-literal-precision` {#e0217}

`Int` の数値が、[`Int` の範囲](../stdlib/types.md#primitives)（-9007199254740991 から 9007199254740991 まで）を超えています。

```kumiki invalid E0217
slot id : Int = 9007199254740993
```

**直し方**: id のように、範囲を超える数は `Text` で持ちます。

## E0235 `null-value` {#e0235}

値として `null` が書かれています。Kumiki に `null` はありません。

```kumiki invalid E0235
slot selected : Option(Int) = null
```

**直し方**: 型を [`Option`](../stdlib/collections.md#option) にして、`None` と書きます。

## E0124 `type-constructor-qualifier` {#e0124}

型引数の必要な型に対して、`.fresh()`、`.parse()`、`.show()` を呼んでいます。

```kumiki invalid E0124
fn read(t: Text) -> Option(Int) = List.parse(t)
```

**直し方**: `Int.parse(t)` のように、型引数を取らない型に対して呼びます。

## E0231 `reserved-type-name` {#e0231}

`type` に、[定義しなくても使える型](../stdlib/types.md)と同じ名前が付いています。

```kumiki invalid E0231
type Result = {home: Int, away: Int}
```

**直し方**: 別の名前にします。使えない名前は[予約された名前](../language/types.md#reserved-names)にあります。

## E0240 `reserved-field-name` {#e0240}

レコードのフィールドに `_tag` という名前が付いています。

```kumiki invalid E0240
type Item = {_tag: Text, count: Int}
```

**直し方**: `tag` のような別の名前にします。ユニオン型のバリアントを示すキーが JSON にあるときは、[`tag=`](../http/json.md#tag) で読み取ります。

## E0241 `tuple-as-type` {#e0241}

型を書く場所に、タプルが `(A, B)` の形で書かれています。

```kumiki invalid E0241
effect load
    cap         = http.get
    in          = Unit
    out         = Result(Tuple(Text, Int), HttpError)
    map-request = {url: "/api/best", decode: Decoder.Json((Text, Int))}
```

**直し方**: 型は `Tuple(Text, Int)` と書きます。`(a, b)` は値の書き方です。

## E0242 `parse-skips-refinement` {#e0242}

[条件](../language/types.md#refinement)のある型の値を、条件を確かめない `parse` で文字列から作っています。

```kumiki invalid E0242
type Port = nominal Int where between(1, 65535)

fn port(t: Text) -> Option(Port) = t.parse-int
```

**直し方**: 条件のある型の `parse` を使います。この例では `Port.parse(t)` です。

## E0247 `refused-literal` {#e0247}

`reducer` が、書き込む場所の[条件](../language/types.md#refinement)を満たさない値を書いています。実行すると、その `reducer` の変更はすべて[取り消されます](../language/reducers.md#commit)。

```kumiki invalid E0247
slot volume : Int where between(0, 11) = 5

tile MaxBtn = button(text="Max")

reducer max on=ui.click(MaxBtn) do= volume := 50
```

**直し方**: 条件を満たす値か、`slot` の初期値を書きます。

## E0248 `invalid-union-tag` {#e0248}

[`tag=`](../http/json.md#tag) を付けられない型に付けています。次のどれかに当てはまります。

- ユニオン型ではない。
- バリアントが、1 つのレコード以外の値を持っている。
- バリアントのレコードに、`tag=` と同じ名前のフィールドがある。
- 名前が `""` か `"_tag"` である。

```kumiki invalid E0248
type Shape tag="kind" = Circle(Float) | Dot
```

**直し方**: `Circle({r: Float})` のように、バリアントにレコードを持たせます。JSON で読み書きしない型なら、`tag=` を書きません。

## E0249 `refused-default` {#e0249}

[フィールドの既定値](../http/json.md#defaults)が、そのフィールドの型の条件を満たしていません。

```kumiki invalid E0249
type Todo = {title: Text where nonempty = ""}
```

**直し方**: 条件を満たす既定値を書くか、フィールドを `Option` にします。`Option` には既定値が要りません。

## E0252 `misplaced-stream` {#e0252}

`Stream` を、`effect` の `out` 以外の場所か、`out` のほかの型の中に書いています。`Stream` は [`effect` が何度も結果を返す](../http/streams.md#stream)ことを表すもので、値の型ではありません。

```kumiki invalid E0252
type Message = {from: Text, text: Text}

slot messages : Stream(Message, SocketError) = []
```

**直し方**: `slot messages : List(Message) = []` のように、届いたアイテムをまとめた型にして、`.item` の `reducer` で 1 つずつ加えます。`out` では、`Stream(Option(T), E)` のように、`Stream` をいちばん外側に書きます。

## E0803 `unimplemented-refinement` {#e0803}

`slot` か `Decoder.Json` の型の、書かれた場所の条件を検査できません。型が、段を重ねるたびに大きくなる引数で自分自身を使っているためです。

```kumiki invalid E0803
type Nest(A) = {value: A, next: Option(Nest(List(A)))}

slot nest : Nest(Text where nonempty) = {value: "a", next: None}
```

**直し方**: `Option(Nest(A))` のように、同じ引数で自分自身を使うように型を定義します。

## E0804 `refinement-args-invalid` {#e0804}

どの値も満たせない[条件](../language/types.md#refinement)か、引数の誤った条件です。

```kumiki invalid E0804
slot age : Int where between(120, 0) = 0
```

**直し方**: 引数を直します。それぞれの条件の引数と、使える型は、[条件](../language/types.md#refinement)の表にあります。

## W0220 `unproven-type-match` {#w0220}

段を重ねるたびに深くなる 2 つの型を比べていて、比較を途中で打ち切りました。そこまでに違いは見つかっていません。

```kumiki invalid W0220
type G(T) = Leaf(T) | Node(G(List(T)))
type H(T) = Leaf(T) | Node(H(List(T)))

fn convert(g: G(Int)) -> H(Int) = g
```

**直し方**: 両方の場所で、どちらか一方の型を使います。このままでもプログラムは動きます。
