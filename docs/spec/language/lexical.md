# 1.2 Lexical Structure {#lexical}

Source text is read as a sequence of tokens: identifiers, literals, symbols and reserved words. Whitespace and comments separate them.

## 1.2.1 Whitespace and Line Breaks {#whitespace}

Spaces, tabs and line breaks separate tokens and mean nothing else. Indentation is free. These two definitions are the same.

```kumiki fragment
fn add(a: Int, b: Int) -> Int = a + b

fn add-again(a: Int, b: Int) -> Int
   = a
     + b
```

## 1.2.2 Comments {#comments}

A comment runs from `#` to the end of the line. There is no form that encloses several lines.

```kumiki fragment
# A whole line
slot count : Int = 0   # the rest of a line
```

These `#` do not start a comment:

- a `#` in a string (`"#fff"`)
- the `#` of a [selector](./reducers.md#selectors): written with no space on either side and followed by an identifier, as in `SaveBtn#new`

## 1.2.3 Identifiers {#identifiers}

An identifier is the name of a definition, a parameter, a field and so on.

```ebnf
identifier ::= [a-zA-Z_] [a-zA-Z0-9_-]*
```

- It has at most 32 characters.
- It may contain `-`, so `count-1` is one name. Write a subtraction with spaces: `count - 1`.
- It may not be a [reserved word](#reserved-words).

The case of the first letter is significant.

| What is named | First character |
|---|---|
| A `slot`, a `fn`, a parameter of a `fn`, a name introduced by `let`, `for` or a pattern | lowercase or `_` (a capital is [E0130](../errors/expressions.md#e0130)) |
| A variant of a `type` (`Some`, `Loaded`) | uppercase |
| A `type`, `tile`, `effect`, `reducer`, `app`, `theme`, `motion` or `test` | either |

## 1.2.4 Literals {#literals}

A literal is a value written out.

| Type | Form | Examples |
|---|---|---|
| [`Int`](../stdlib/types.md#primitives) | A whole number written with digits alone | `0` `42` `-1` |
| [`Float`](../stdlib/types.md#primitives) | A number with digits on both sides of the point | `1.0` `0.5` `-40.25` |
| [`Text`](../stdlib/types.md#primitives) | Characters between `"` | `"hello"` `""` |
| [`Bool`](../stdlib/types.md#primitives) | `true` or `false` | `true` |
| [`Unit`](../stdlib/types.md#primitives) | `()` | `()` |

`1.` and `.5` are not literals, and there is no exponent form such as `1e5`. An `Int` literal is between -9007199254740991 and 9007199254740991 ([E0217](../errors/types.md#e0217)).

A string may contain these escapes.

| Written | Character |
|---|---|
| `\n` | line feed |
| `\t` | tab |
| `\r` | carriage return |
| `\"` | `"` |
| `\\` | `\` |
| `\u{1F600}` | the Unicode character with that hexadecimal code |

Lists, records, maps and tuples are defined in [Expressions](./expressions.md#collections), and lengths of time such as `300ms` with [`effect`](./effects.md#duration).

## 1.2.5 Symbols {#symbols}

These symbols are operators. [Operators](./expressions.md#operators) defines the types they take and give.

| Symbol | Meaning | Example |
|---|---|---|
| `+` `-` `*` `/` `%` | add, subtract, multiply, divide, remainder | `price * 2` |
| `+` | join texts | `"Hi, " + name` |
| `-` (prefix) | negate a number | `-x` |
| `==` `!=` | equal, not equal | `filter == All` |
| `<` `>` `<=` `>=` | compare | `count < 10` |
| `&&` | both are true. `&` means the same | `open && ready` |
| `\|\|` | at least one is true. `\|` means the same | `a \|\| b` |
| `!` (prefix) | not. `not` means the same | `!done`, `not done` |

In an arm of a `match`, a `|` is easily confused with the start of the next arm. Write `||` for "at least one is true".

These symbols have other uses.

| Symbol | Used in | Details |
|---|---|---|
| `=` | The body of a definition, a named argument, a field of a record | each definition |
| `:=` | An assignment to a `slot` | [Assignment](./reducers.md#assignment) |
| `:` | A type annotation, an entry of a record or a map, a prop | [Types](./types.md), [Props](./tiles.md#props) |
| `->` | The result type of a `fn`, an arm of a `match`, a route | [`fn`](./functions.md), [`match`](./expressions.md#match), [`app`](./app.md) |
| `->>` | A redirect | [Redirects](../routing/routes.md#redirects) |
| `\|` | Between the variants of a union type, and before an arm of a `match` | [Union types](./types.md#union), [`match`](./expressions.md#match) |
| `.` | A field, a method call, the parts of an event name or a capability | [Expressions](./expressions.md#access) |
| `( )` | Arguments, grouping, tuples | [Expressions](./expressions.md) |
| `{ }` | Records, maps, props, blocks of statements | [Expressions](./expressions.md#collections), [Statements](./reducers.md#statements) |
| `[ ]` | Lists, access by position or key | [Expressions](./expressions.md#collections) |
| `,` | Between arguments or elements | — |
| `;` | Between statements on one line | [Statements](./reducers.md#statements) |
| `#` | The id in a selector | [Selectors](./reducers.md#selectors) |
| `$` | The name of a value that is handed over (`$1`, `$el`) | [Positional names](./expressions.md#positionals) |
| `@` | A token of the theme (`@colors.primary`) | [Token references](../style/props.md#tokens) |

## 1.2.6 Reserved Words {#reserved-words}

These words are not identifiers.

| Word | Use | Details |
|---|---|---|
| `type` `slot` `effect` `reducer` `tile` `fn` `app` `test` | Start a definition | [Kinds of definition](./program.md#kinds) |
| `nominal` | Makes a type that is told apart by its name | [`nominal`](./types.md#nominal) |
| `where` | Adds a condition on the value to a type | [Refinements](./types.md#refinement) |
| `cap` `in` `out` `policy` `retry` | Clauses of an `effect`. `in` is also used by `tile`, `for` and `let` | [`effect`](./effects.md), [`tile`](./tiles.md) |
| `on` `do` | Clauses of a `reducer` | [`reducer`](./reducers.md) |
| `emit` | Emits an `effect` | [`emit`](./reducers.md#emit) |
| `let` | Names a value | [`let` statement](./reducers.md#statements), [`let` expression](./expressions.md#let) |
| `if` `then` `else` | Choose by a condition | [`if`](./expressions.md#if) |
| `match` `with` | Choose by the shape of a value | [`match`](./expressions.md#match) |
| `for` | Repeats | [`for` statement](./reducers.md#statements), [`for` tile](./tiles.md#control) |
| `when` | Shows a tile only while a condition holds | [`when` tile](./tiles.md#control) |
| `true` `false` | The truth values | [Literals](#literals) |
| `now` | The current time, a `Time` | [`now`](../stdlib/functions.md#now) |
| `fresh` | Makes a new id (`TodoId.fresh()`) | [Making ids](../stdlib/functions.md#fresh) |
| `null` | Not usable: [E0235](../errors/types.md#e0235). An [`Option`](../stdlib/collections.md#option) expresses a value that may be absent | — |
| `self` | Not usable | — |

Apart from `true`, `false`, `now` and `null`, a reserved word may be the name of a record's field (`{type: "a"}`).

## 1.2.7 Limits {#limits}

| What | Limit | When it is exceeded |
|---|---|---|
| The length of an identifier | 32 characters | [E0000](../errors/program.md#e0000) |
| The nesting of expressions, types, patterns and tiles in one definition | 256 levels | [E0000](../errors/program.md#e0000) |
| The nesting of the whole screen, with the body of each called `tile` in place | 256 levels | [E0237](../errors/tiles.md#e0237) |
