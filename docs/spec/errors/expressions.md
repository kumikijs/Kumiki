# 11.4 Names and Expressions {#expressions}

Errors about names that do not exist, and about [expressions](../language/expressions.md), [`match`](../language/expressions.md#match) and [`fn`](../language/functions.md).

## E0103 `undef-ref` `undef-slot` {#e0103}

A name does not exist where it is written. `undef-slot` is the kind for a name on the left of `:=`.

```kumiki invalid E0103
slot count : Int = 0

tile Total = text((cuont + 1).show)
```

**Fix**: Look for one of these causes.

- The spelling is wrong.
- A subtraction is written without spaces. `count-1` is one name. Write `count - 1`.
- The name belongs to a [smaller part](../language/reducers.md#scope) of the definition, such as the inside of a `for`.
- The name is that of an `effect`. An expression can only ask [whether it is running](../language/effects.md#running), with `name.running`.
- `$1` is used in a `tile` without [`in=`](../language/tiles.md#input), or `$2` where [only `$1` exists](../stdlib/collections.md#element-expressions).

## E0108 `undef-member` {#e0108}

The type of a value does not have this field or method. An `effect` has no `.item` when its `out` is no [`Stream`](../http/streams.md).

```kumiki invalid E0108
slot names : List(Text) = []

tile Count = text(names.size.show)
```

**Fix**: Use a member of the type. [Collections](../stdlib/collections.md) and [Values](../stdlib/values.md) list those of each type: a `List` has `.length`, a `Map` and a `Set` have `.size`. A field is read without `( )`.

## E0116 `undef-call` `undef-variant` `undef-qualifier` {#e0116}

No such thing exists.

| Kind | What does not exist |
|---|---|
| `undef-call` | the function that is called |
| `undef-variant` | the variant. A name that starts with a capital letter is a variant |
| `undef-qualifier` | the name before the `.`, as in `Tiem.parse(t)` |

```kumiki invalid E0116
slot total : Float = 0.0

tile Total = text(formt("{0} yen", total.show))
```

**Fix**: Correct the spelling, or define the [`fn`](../language/functions.md) or the variant. The functions that exist without a definition are in [Functions](../stdlib/functions.md).

## E0122 `duplicate-pattern-bind` {#e0122}

One pattern gives the same name to two values.

```kumiki invalid E0122
type Shape = Box(Int, Int) | Dot

fn area(s: Shape) -> Int = match s with | Box(a, a) -> a * a | Dot -> 0
```

**Fix**: Give them different names, and write `_` for a value that is not used.

## E0127 `fn-as-value` {#e0127}

A `fn` is written without `( )` where a value goes.

```kumiki invalid E0127
fn greeting() -> Text = "Hello"

tile Title = text(greeting)
```

**Fix**: Call it: `greeting()`. Only the methods that take an [expression for each element](../language/functions.md#passing), such as `.map`, take the bare name.

## E0130 `capitalised-bind` {#e0130}

A name that a pattern or an event gives to a value starts with a capital letter. It looks like a variant, but it takes any value.

```kumiki invalid E0130
type Color = Red | Blue
type Paint = Wrap(Color) | Bare

fn is-red(p: Paint) -> Bool = match p with | Wrap(Red) -> true | Bare -> false
```

**Fix**: Write a name in small letters, and compare it: `Wrap(c) -> c == Red`.

## E0207 `pat-arity-mismatch` {#e0207}

A pattern has another number of parts than the value.

```kumiki invalid E0207
fn first(pair: Tuple(Int, Int)) -> Int = match pair with | (a, b, c) -> a
```

**Fix**: Write as many names as the variant or the `Tuple` has values. Write `_` for those that are not used.

## E0208 `pat-type-mismatch` {#e0208}

A pattern can never match a value of this type, such as a pattern of a variant for an `Int`.

```kumiki invalid E0208
fn read(n: Int) -> Int = match n with | Some(x) -> x | _ -> 0
```

**Fix**: Write a [pattern](../language/expressions.md#patterns) for the type of the value.

## E0209 `pat-unknown-variant` {#e0209}

A pattern names a variant that the union does not have. Its branch may be written for an outer `match`: an inner `match` takes every branch after it. The message then names both.

```kumiki invalid E0209
type Status = Idle | Busy

fn label(s: Status) -> Text = match s with | Idle -> "idle" | Bsy -> "busy" | _ -> ""
```

**Fix**: Correct the spelling, or add the variant to the union. Where the branch is for an outer `match`, close the inner one off as in [W0219](#w0219).

## E0213 `call-arity-mismatch` {#e0213}

A function, a method, an `emit` or a mock is given a wrong number of arguments. No argument can be left out.

```kumiki invalid E0213
fn add(a: Int, b: Int) -> Int = a + b

slot total : Int = add(1)
```

**Fix**: Write all the arguments. An effect with `in=Unit` is emitted without any: `emit reload()`.

## E0218 `for-over-non-list` {#e0218}

A `for` repeats over something that is not a `List`.

```kumiki invalid E0218
slot scores : Map(Text, Int) = {}

tile Board = column(for name in scores text(name))
```

**Fix**: Turn it into a `List`.

| Type | Write |
|---|---|
| `Map` | `.keys`, `.values` or `.entries` |
| `Set` | `.to-list` |
| `Option(List(T))` | `.get-or([])` |
| `Text` | `.split(",")` |

## E0227 `non-exhaustive-match` {#e0227}

A `match` that gives a value has no branch for some values. The message lists them.

```kumiki invalid E0227
type Status = Idle | Busy | Broken

fn label(s: Status) -> Text = match s with | Idle -> "idle" | Busy -> "busy"
```

**Fix**: Add the branches, or end with `| _ -> …`. A `match` inside a branch takes all the branches after it. Put the inner one in `( )` to end it.

## E0232 `index-into-set` {#e0232}

A `Set` is read with `[ ]`.

```kumiki invalid E0232
slot tags : Set(Text) = {}

fn tagged(all: Set(Text), t: Text) -> Bool = all[t]
```

**Fix**: Ask whether it holds a value with [`.has`](../stdlib/collections.md#set): `all.has(t)`.

## E0238 `unindexable-read` {#e0238}

A value that is not a `List` or a `Map` is read with `[ ]`.

```kumiki invalid E0238
fn first(t: Text) -> Text = t[0]
```

**Fix**: Read a field with `.name`, the value of an `Option` with [`.get-or`](../stdlib/collections.md#option), and a part of a `Text` with [`.slice`](../stdlib/values.md#text).

## E0246 `untyped-fold-init` {#e0246}

A [`.fold`](../stdlib/collections.md#list) starts from `{}`, and nothing says whether it is a `Map`, a `Set` or a record.

```kumiki invalid E0246
slot numbers : List(Int) = [3, 12]

tile Count = text(numbers.fold({}, if $2 > 9 then $1.remove($2) else $1).size.show)
```

**Fix**: Start from a value with a type, such as `empty()` with `fn empty() -> Set(Int) = {}`.

## E0305 `fn-impurity` {#e0305}

A `fn` reads a `slot` or asks [whether an `effect` is running](../language/effects.md#running), or an `emit` is written outside a `reducer`.

```kumiki invalid E0305
slot rate : Float = 1.1

fn taxed(price: Float) -> Float = price * rate
```

**Fix**: Pass the value as an argument: `fn taxed(price: Float, rate: Float)`. Move an `emit` into a [`reducer`](../language/reducers.md).

## E0801 `undef-method` {#e0801}

A method is called that no type has. A method that only another type has is [E0108](#e0108).

```kumiki invalid E0801
slot names : List(Text) = []

fn pick(names: List(Text)) -> List(Text) = names.fitler($1 != "")
```

**Fix**: Write the method that the message names, or one from [Collections](../stdlib/collections.md) or [Values](../stdlib/values.md). [Some methods of other languages](../tools/fix.md#other-names) have another name: `.toUpperCase()` is `.upper`.

## E0802 `unimplemented-function` {#e0802}

A function cannot be used in this form.

- `T.parse(text)` of a type that is not read from text, such as a record or a union.
- `T.fresh()` of a type that is not a `Text`.
- `trace`.

```kumiki invalid E0802
type Point = {x: Int, y: Int}

fn read(t: Text) -> Option(Point) = Point.parse(t)
```

**Fix**: Read the parts with `Int.parse` and the like, and make the value in a `fn`. Read JSON with [`Point.from-json(t)`](../stdlib/functions.md#from-json). Define an id as `nominal Text`.

## W0214 `fmt-placeholder-argument-mismatch` {#w0214}

The text of a [`fmt`](../stdlib/functions.md#fmt) and its arguments do not correspond. A `{n}` without an argument stays as it is, and an argument without a `{n}` is not shown.

```kumiki invalid W0214
slot name : Text = "Ann"

tile Hello = text(fmt("Hello, {0} ({1})", name))
```

**Fix**: Write one argument for each number, starting from `{0}`.

## W0219 `unreachable-nested-arm` {#w0219}

A branch is never used, because it belongs to an inner `match` whose branches above it already take every value.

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

**Fix**: Put the inner `match` in `( )`, or in `{ }` when its branches are statements. Move one whose branches are tiles into a `tile` of its own. The branch after it then belongs to the outer one. [`kumiki fix app.kumiki W0219`](../tools/fix.md#codes) writes the brackets.

## W0232 `partial-match` {#w0232}

A `match` of a [statement](../language/reducers.md#statements) or of a [`tile`](../language/tiles.md#control) has no branch for some values. It does nothing, or shows nothing, for them. The message lists them.

```kumiki invalid W0232
type Status = Idle | Busy | Failed(Text)

slot status : Status = Idle

tile Label = match status with | Idle -> text("idle") | Busy -> text("busy")
```

**Fix**: Add the branches. Where nothing is to be done or shown, say so with `()`: `| Failed(_) -> ()`, or `| _ -> ()` for all the rest. [`kumiki fix app.kumiki W0232`](../tools/fix.md#codes) adds the missing branches with `()`, to be filled in.

## W0237 `unknown-time-token` {#w0237}

The pattern of a [`format`](../stdlib/values.md#time-format) has letters that stand for no part of a time, so they are shown as they are.

```kumiki invalid W0237
slot due : Time = now

tile Due = text(due.format("YYYY-MM-DD"))
```

**Fix**: Use the [parts](../stdlib/values.md#time-format): `"yyyy-MM-dd"`. Join words with `+`: `"Due " + due.format("MM/dd")`. There is no part for the name of a month or a day, or for a 12-hour clock.
