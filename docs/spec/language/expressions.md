# 1.9 Expressions {#expressions}

An expression stands for a value. It is written as the initial value of a `slot`, the right side of an assignment in a `reducer`, a value passed to a `tile`, the body of an `fn` and so on.

```ebnf
expr     ::= literal | identifier | record | map | list | tuple
           | expr '.' name                                   ; a field, a method
           | expr '.' name '(' (arg (',' arg)*)? ')'         ; a call to a method
           | expr '[' expr ']'                               ; a position or a key
           | identifier '(' (arg (',' arg)*)? ')'            ; a call to an fn, a variant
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

## 1.9.1 Putting Values Together {#collections}

| Written as | Type | Meaning |
|---|---|---|
| `[1, 2, 3]` | `List(Int)` | A [list](../stdlib/collections.md#list). `[]` is an empty one |
| `{name: "Ann", age: 30}` | `{name: Text, age: Int}` | A [record](./types.md#record). `name = "Ann"` is the same |
| `{name, age}` | `{name: Text, age: Int}` | Short for `{name: name, age: age}` |
| `{"a": 1, "b": 2}` | `Map(Text, Int)` | A [map](../stdlib/collections.md#map). `{}` is an empty one |
| `{(key): 1}` | `Map(Text, Int)` | A map whose key is the value of a name |
| `(1, "a")` | `Tuple(Int, Text)` | A [tuple](../stdlib/collections.md#tuple) |
| `Some(1)`, `None` | `Option(Int)` | A [variant](./types.md#union) |

`{ }` is a record when its first key is a name, and a map when it is anything else: a text, a number, `(key)`, `true` or `false`.

A set is made from a list: `["a", "b"].to-set`.

## 1.9.2 Reading and Calling {#access}

| Written as | Value | When there is none |
|---|---|---|
| `user.name` | a field of a record | [E0108](../errors/expressions.md#e0108) |
| `title.trim`, `title.trim()` | the result of a method without arguments, whose parentheses may be left out | [E0108](../errors/expressions.md#e0108) |
| `title.starts-with("a")` | the result of a method with arguments | [E0108](../errors/expressions.md#e0108) |
| `todos[id]` | the value of the key `id` in a `Map` | [panics](../lifecycle/errors.md#panic) when it runs. `todos.get(id)` answers an `Option` |
| `items[0]` | the element of a `List` at a position counted from 0 | [panics](../lifecycle/errors.md#panic) when it runs. `items.get(0)` answers an `Option` |
| `double(2)` | the result of an [`fn`](./functions.md) or a [built-in function](../stdlib/functions.md) | [E0116](../errors/expressions.md#e0116) |

The methods of each type are defined in the [standard library](../stdlib/collections.md).

`.copy` makes a new record with some fields changed. The record it is called on stays as it was.

```kumiki fragment
type User = {name: Text, age: Int}

fn birthday(user: User) -> User = user.copy(age=user.age + 1)
```

## 1.9.3 Operators {#operators}

The operators, from the one that binds tightest. Operators of the same precedence are computed from the left.

| Precedence | Operator | Takes | Result |
|---|---|---|---|
| 1 | `.` `[ ]` `( )` | — | — |
| 2 | prefix `-` | `Int`, `Float` | the same type |
| 2 | prefix `!` `not` | `Bool` | `Bool` |
| 3 | `*` `%` | `Int`, `Float` | `Int` for two `Int`s, `Float` otherwise |
| 3 | `/` | `Int`, `Float` | always `Float` |
| 4 | `+` `-` | `Int`, `Float` | `Int` for two `Int`s, `Float` otherwise |
| 4 | `+` | a `Text` on either side | `Text` |
| 5 | `<` `>` `<=` `>=` | two numbers, two `Text`s or two `Time`s | `Bool` |
| 5 | `==` `!=` | anything | `Bool` |
| 6 | `&&` `&` | `Bool` | `Bool` |
| 7 | `\|\|` `\|` | `Bool` | `Bool` |

Any other type is [E0201](../errors/types.md#e0201).

- **Signs**: the `-` of a number is part of it, so `-5.abs` is `(-5).abs`. Before anything else it is an operator: `-x.abs` is `-(x.abs)`.
- **Division**: `5 / 2` is `2.5`. For a whole number, [round it](../stdlib/values.md#numbers), as in `(5 / 2).to-int`. Dividing by 0 gives `Infinity` or `NaN` and does not panic.
- **Remainder**: `a % b` has the sign of `a`. `-5 % 3` is `-2`.
- **Joining text**: in `"Left: " + count`, the side that is not a `Text` becomes the same text as its [`.show`](../stdlib/values.md#show).
- **Equality**: values are compared by what they hold. Lists, records and variants are equal when everything in them is. `NaN` equals nothing, itself included.
- **Comparing a `Set`**: two sets are equal when they have the same elements. A list literal beside a `Set` is read as a `Set`, as in `picked == []`. Turn any other `List` into one with [`to-set`](../stdlib/collections.md#list) ([E0201](../errors/types.md#e0201)).
- **Comparing `nominal` types**: two [`nominal`](./types.md#nominal) types of different names cannot be compared ([E0201](../errors/types.md#e0201)).
- **Logic**: `a && b` does not compute `b` when `a` is `false`, and `a || b` does not when `a` is `true`.

To add to a `Time` or subtract from it, use [`plus` and `diff`](../stdlib/values.md#time).

## 1.9.4 `if` {#if}

`if` chooses a value by a condition, which is a `Bool`. `else` cannot be left out.

```kumiki fragment
fn sign(n: Int) -> Text = if n > 0 then "positive" else if n < 0 then "negative" else "zero"
```

The value of every branch must be [assignable](./types.md#assignability) to the type of the place the expression is written in.

### Types That Are Joined {#joined}

Where the place has no declared type, such as a `let`, the type is made from those of the branches. The branches of a `match`, the items of a list, and the keys and the values of a map are joined in the same way.

| Types | Joined |
|---|---|
| `Int` and `Float` | `Float` |
| [`nominal`](./types.md#nominal) types of the same base | the base |
| `None` and `Some(1)` | `Option(Int)` |
| a [union](./types.md#union) and its variants, or variants of one union | the union |
| a [`Set`](../stdlib/collections.md#set) and a list such as `["a"]` | the `Set` |
| records of the same fields, or collections of one kind | the record or the collection, with each part joined |

Types that cannot be joined are [E0201](../errors/types.md#e0201). Three places take branches and items of different types: the request of a [`map-request`](./effects.md#map-request), and the props and the content of a [built-in element](../stdlib/elements.md).

```kumiki fragment
slot count : Int = 0

tile Count = text(if count > 0 then count else "none")
```

## 1.9.5 `match` {#match}

`match` chooses the first branch that fits a value.

```kumiki fragment
type Shape = Circle(Float) | Rect(Float, Float) | Empty

fn area(shape: Shape) -> Float
   = match shape with
       | Circle(r)  -> 3.14 * r * r
       | Rect(w, h) -> w * h
       | Empty      -> 0.0
```

Every value must have a branch that fits it ([E0227](../errors/expressions.md#e0227) otherwise).

### Patterns {#patterns}

One of these stands between the `|` and the `->` of a branch.

| Pattern | What it fits | Example |
|---|---|---|
| a variant | the variant of that name. The names in the parentheses read the values it holds | `Some(x)`, `Rect(w, _)`, `Empty` |
| a tuple | a tuple whose items each fit their pattern | `(Some(a), None)` |
| a name that starts with a lowercase letter | every value, which the name reads | `other` |
| `_` | every value | `_` |

- There is one name in the parentheses for each value the variant holds ([E0207](../errors/expressions.md#e0207)). `_` stands for one that is not read.
- Only names and `_` can be written in the parentheses of a variant. To tell the values inside apart, use another `match`.
- A text, a number or a boolean cannot be a pattern. Use `if`.

A `match` inside a branch takes every branch written after it. When the outer `match` has more branches, put the inner one in parentheses. An inner `match` of statements goes in `{ }`, and one of tiles into a `tile` of its own.

```kumiki fragment
fn label(value: Option(Option(Int))) -> Text
   = match value with
       | Some(inner) -> (match inner with
                           | Some(n) -> n.show
                           | None    -> "empty")
       | None        -> "none"
```

The `match` of a [statement](./reducers.md#statements) and of a [`tile`](./tiles.md#control) may have no branch that fits, and [W0232](../errors/expressions.md#w0232) then warns of the values left out. End it with `| _ -> ()` to leave them out on purpose.

## 1.9.6 `let` {#let}

`let name = value in expression` names a value for use in the expression. The whole is the value of the expression after `in`.

```kumiki fragment
fn price-label(price: Int, count: Int) -> Text
   = let total = price * count in
     if total > 10000 then "$" + total + " (free shipping)" else "$" + total
```

- The name can be read only in the expression after `in`.
- A name that is already in use outside means the inner value there.
- Another `let` may follow `in`.

## 1.9.7 Positional Names and Element Expressions {#positionals}

A name that starts with `$` is a value the place it is written in was given.

| Place | Name | Value |
|---|---|---|
| a [`tile`](./tiles.md#input) with `in=` | `$1` | the value passed to it |
| the [`map-request`](./effects.md#map-request), the `latest-per-key` and the `share` of an `effect` | `$1` | the value passed to `emit` |
| an `fn` | `$1`, `$2`, … | its first, second, … argument |
| a `reducer` | `$event` and others | the [values of the event](./reducers.md#payload) |
| an element expression | `$1`, `$2` | what the method gives it |

Anywhere else it is [E0103](../errors/expressions.md#e0103).

A method such as `map` or `filter` takes an expression to compute for each element, written as its argument. `$1` and `$2` are the element.

```kumiki fragment
fn doubled(ns: List(Int)) -> List(Int)                = ns.map($1 * 2)
fn total(ns: List(Int)) -> Int                        = ns.fold(0, $1 + $2)
fn cheap(prices: Map(Text, Int)) -> Map(Text, Int)    = prices.filter($2 < 1000)
fn names(prices: Map(Text, Int)) -> List(Text)        = prices.entries.sort-by($2).map($1)
```

- [Each method decides](../stdlib/collections.md#element-expressions) what `$1` and `$2` are.
- The name of an `fn` can stand alone there ([Passing an `fn` to a method](./functions.md#passing)).
- In an element expression inside another, `$1` is the inner element. Name the outer one with a `let`.

```kumiki fragment
fn scaled(rows: List(List(Int))) -> List(List(Int))
   = rows.map(let row = $1 in row.map($1 * row.length))
```

There are no anonymous functions.
