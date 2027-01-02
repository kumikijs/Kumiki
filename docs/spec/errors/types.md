# 11.3 Types and Values {#types}

Errors about [types](../language/types.md), and about values that do not fit them.

## E0009 `type-cycle` {#e0009}

A `type` is defined as itself, directly or through other names.

```kumiki invalid E0009
type A = B
type B = A
```

**Fix**: Define one of them with something else. A type may use its own name inside a record, a union or a container: `type Tree = {children: List(Tree)}`.

## E0117 `undef-type` {#e0117}

A type of this name does not exist.

```kumiki invalid E0117
slot user : Optoin(Text) = None
```

**Fix**: Correct the spelling, or define the [`type`](../language/types.md). `String` is [`Text`](../tools/fix.md#other-names) in Kumiki. The types that exist without a definition are in [Types](../stdlib/types.md).

## E0201 `type-mismatch` {#e0201}

A value does not have the type that its place takes. These are the common cases.

| Place | Type it takes |
|---|---|
| the initial value of a `slot`, the right side of `:=`, an argument, a field | the declared type |
| `+` `-` `*` `/` `%` `<` `>` and the like | numbers, or what [Operators](../language/expressions.md#operators) lists |
| `&&`, `\|\|`, `!`, the condition of `if` and `when`, `invariant` | `Bool` |
| a prop | the type in [Props](../stdlib/props.md) |
| the two sides of `==` and `!=` | the same type where one is a `Set`, or both are `nominal` |
| a branch of `if` or `match`, or an element of a list, where no type is declared | one that [joins](../language/expressions.md#joined) with those before it |

```kumiki invalid E0201
slot count : Int = "0"
```

**Fix**: Write a value of the type, or change the declared type. A number becomes a text with [`.show`](../stdlib/values.md#show), and a text a number with [`.parse-int`](../stdlib/values.md#text). Take the value out of an `Option` with [`.get-or`](../stdlib/collections.md#option) or [`match`](../language/expressions.md#match).

## E0202 `emit-arg-type-mismatch` {#e0202}

The argument of an `emit` does not have the type of the effect's `in`.

```kumiki invalid E0202
tile GoBtn = button(text="About")

reducer go on=ui.click(GoBtn) do= emit navigate("/about")
```

**Fix**: Pass a value of that type. The `in` of a standard effect is in [Standard effects](../stdlib/effects.md): `navigate` takes `{path: "/about"}`.

## E0204 `effect-id-misuse` {#e0204}

An [`EffectId`](../stdlib/types.md#effect-id) or a `Decoder` is used in a way it does not allow, such as shown as text, compared with `<`, or added.

```kumiki invalid E0204
slot running : EffectId = EffectId.none

tile Status = text(running)
```

**Fix**: Keep an `EffectId` in a `slot`, compare it with `==` or `!=`, or pass it to an effect on `http.cancel`. Nothing else can be done with it.

## E0210 `type-arity-mismatch` {#e0210}

A type is given a wrong number of type arguments.

```kumiki invalid E0210
slot ages : Map(Int) = {}
```

**Fix**: Write as many as the type takes: `Map(Text, Int)`. A parameter of a `type` takes none.

## E0214 `missing-record-field` {#e0214}

A record lacks a field that its type has.

```kumiki invalid E0214
type User = {name: Text, email: Option(Text)}

slot user : User = {name: "Ann"}
```

**Fix**: Write every field. A field that may have no value is an `Option`, and is written as `email: None`.

## E0215 `unknown-record-field` {#e0215}

A record has a field that its type does not. The record may also be the argument of [`.copy`](../language/types.md#record), or a [`map-request`](../stdlib/capabilities.md#requests), whose fields depend on the capability.

```kumiki invalid E0215
type Point = {x: Int, y: Int}

slot origin : Point = {x: 0, y: 0, z: 0}
```

**Fix**: Correct the name of the field, remove it, or add it to the type.

## E0216 `unknown-variant` {#e0216}

The union does not have this variant.

```kumiki invalid E0216
type Status = Idle | Busy

slot status : Status = Ready
```

**Fix**: Write one of the variants of the union, or add this one to it.

## E0217 `int-literal-precision` {#e0217}

An `Int` literal is outside the [range of `Int`](../stdlib/types.md#primitives), from -9007199254740991 to 9007199254740991.

```kumiki invalid E0217
slot id : Int = 9007199254740993
```

**Fix**: Keep a larger number, such as an id, as a `Text`.

## E0235 `null-value` {#e0235}

`null` is written as a value. Kumiki has no `null`.

```kumiki invalid E0235
slot selected : Option(Int) = null
```

**Fix**: Declare an [`Option`](../stdlib/collections.md#option), and write `None`.

## E0124 `type-constructor-qualifier` {#e0124}

`.fresh()`, `.parse()` or `.show()` is called on a type that still needs its type arguments.

```kumiki invalid E0124
fn read(t: Text) -> Option(Int) = List.parse(t)
```

**Fix**: Call it on a type without type arguments, such as `Int.parse(t)`, or on a `type` that gives the type a name.

## E0231 `reserved-type-name` {#e0231}

A `type` has the name of a type that exists [without a definition](../stdlib/types.md).

```kumiki invalid E0231
type Result = {home: Int, away: Int}
```

**Fix**: Choose another name. The reserved ones are in [Reserved names](../language/types.md#reserved-names).

## E0240 `reserved-field-name` {#e0240}

A field of a record is named `_tag`.

```kumiki invalid E0240
type Item = {_tag: Text, count: Int}
```

**Fix**: Choose another name, such as `tag`. To read JSON that marks the variant of a union with a key, use [`tag=`](../http/json.md#tag).

## E0241 `tuple-as-type` {#e0241}

A tuple is written as `(A, B)` where a type is expected.

```kumiki invalid E0241
effect load
    cap         = http.get
    in          = Unit
    out         = Result(Tuple(Text, Int), HttpError)
    map-request = {url: "/api/best", decode: Decoder.Json((Text, Int))}
```

**Fix**: Write the type as `Tuple(Text, Int)`. `(a, b)` is a value.

## E0242 `parse-skips-refinement` {#e0242}

A text is read with `parse` into a type with a [condition](../language/types.md#refinement), by a `parse` that does not check the condition.

```kumiki invalid E0242
type Port = nominal Int where between(1, 65535)

fn port(t: Text) -> Option(Port) = t.parse-int
```

**Fix**: Use `parse` of the type with the condition: `Port.parse(t)`.

## E0247 `refused-literal` {#e0247}

A `reducer` writes a literal that does not meet the [condition](../language/types.md#refinement) of its place. All changes of that run would be [discarded](../language/reducers.md#commit).

```kumiki invalid E0247
slot volume : Int where between(0, 11) = 5

tile MaxBtn = button(text="Max")

reducer max on=ui.click(MaxBtn) do= volume := 50
```

**Fix**: Write a value that meets the condition, or the initial value of the `slot`.

## E0248 `invalid-union-tag` {#e0248}

[`tag=`](../http/json.md#tag) is written on a type that cannot have it.

- The type is not a union.
- A variant carries something other than one record.
- The record of a variant has a field with the name that `tag=` gives.
- The name is `""` or `"_tag"`.

```kumiki invalid E0248
type Shape tag="kind" = Circle(Float) | Dot
```

**Fix**: Give the variant a record: `Circle({r: Float})`. Leave out `tag=` when the type is not read from or written to JSON.

## E0249 `refused-default` {#e0249}

The [default value of a field](../http/json.md#defaults) does not meet the condition of the field's type.

```kumiki invalid E0249
type Todo = {title: Text where nonempty = ""}
```

**Fix**: Write a default that meets the condition, or make the field an `Option`, which needs none.

## E0252 `misplaced-stream` {#e0252}

A `Stream` is written in another place than the `out` of an `effect`, or inside another type there. It says how often an [`effect` answers](../http/streams.md#stream), and no value has that type.

```kumiki invalid E0252
type Message = {from: Text, text: Text}

slot messages : Stream(Message, SocketError) = []
```

**Fix**: Keep what the items add up to: `slot messages : List(Message) = []`, to which a `reducer` on `.item` adds each. In an `out`, write the `Stream` outermost: `Stream(Option(T), E)`.

## E0803 `unimplemented-refinement` {#e0803}

A condition in the type of a `slot` or of a `Decoder.Json` cannot be checked where it is written, because the type applies itself with a larger argument at every level.

```kumiki invalid E0803
type Nest(A) = {value: A, next: Option(Nest(List(A)))}

slot nest : Nest(Text where nonempty) = {value: "a", next: None}
```

**Fix**: Define the type so that it uses itself with the same argument: `Option(Nest(A))`.

## E0804 `refinement-args-invalid` {#e0804}

A [condition](../language/types.md#refinement) cannot be met by any value, or has arguments it does not take.

```kumiki invalid E0804
slot age : Int where between(120, 0) = 0
```

**Fix**: Correct the arguments. The table of [Refinements](../language/types.md#refinement) lists the arguments and the types of each condition.

## W0220 `unproven-type-match` {#w0220}

Two types are compared that nest deeper at every level, and the comparison was stopped. No difference was found before that.

```kumiki invalid W0220
type G(T) = Leaf(T) | Node(G(List(T)))
type H(T) = Leaf(T) | Node(H(List(T)))

fn convert(g: G(Int)) -> H(Int) = g
```

**Fix**: Use one of the two types in both places. The program runs as it is.
