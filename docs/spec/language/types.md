# 1.3 The `type` Layer {#type}

A `type` definition gives a type a name. A type decides which values are possible.

```kumiki fragment
type TodoId = nominal Text
type Title  = Text where nonempty where len-lt(100)
type Status = Open | Done | Snoozed(Time)
type Todo   = {id: TodoId, title: Title, status: Status}
```

These define `TodoId`, an id; `Title`, a text of 1 to 99 characters; `Status`, one of three states; and `Todo`, made of the others.

## 1.3.1 Syntax {#syntax}

A `type` is written in this form ([notation](./program.md#notation)).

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

A type is written in one of these six ways, which can be combined.

| Form | Type | Section |
|---|---|---|
| `Int`, `Todo` | A type referred to by name | A [built-in type](../stdlib/types.md) or one the program defines |
| `List(Todo)` | A type applied to arguments | [Type parameters](#parameters) |
| `{id: Int, name: Text}` | A record type | [Record types](#record) |
| `Open \| Done` | A union type | [Union types](#union) |
| `nominal Text` | A type told apart by its name | [`nominal`](#nominal) |
| `Int where positive` | A type with a condition | [Refinements](#refinement) |

The `type-tag` (`tag="…"`) and the `= expr` of a field say how JSON is read. [The JSON of a union](../http/json.md#union) and [Default values of fields](../http/json.md#defaults) define them.

## 1.3.2 Record Types {#record}

A record type is a set of named fields.

```kumiki fragment
type Point = {x: Float, y: Float}

slot origin : Point = {x: 0.0, y: 0.0}
```

- A record value has every field written. A missing one is [E0214](../errors/types.md#e0214) and an extra one is [E0215](../errors/types.md#e0215).
- No field is optional. Give a field that may have no value the type [`Option(T)`](../stdlib/collections.md#option).
- A field name is written once ([E0008](../errors/program.md#e0008)).
- No field is named `_tag` ([E0240](../errors/types.md#e0240)).

## 1.3.3 Union Types {#union}

A value of a union type is exactly one of the **variants** it lists. A variant is a name, and may carry values.

```kumiki fragment
type LoadState = Idle | Loading | Loaded(Text) | Failed(Int, Text)

slot state : LoadState = Idle

fn label(s: LoadState) -> Text
   = match s with
       | Idle            -> "not loaded"
       | Loading         -> "loading"
       | Loaded(body)    -> body
       | Failed(code, _) -> "error " + code.show
```

- A value is the name of a variant (`Idle`), or the name with its values (`Loaded("text")`).
- [`match`](./expressions.md#match) tells which variant a value is and takes its values out.
- The name of a variant starts with a capital letter.
- A `|` may stand before the first variant, so that each has a line of its own. A union of one variant needs it: `type Id = | Only(Int)`.
- `Int | Text` declares two variants named `Int` and `Text`. For "a number or a text", name them: `Number(Int) | Word(Text)`.
- One union type lists a variant once ([E0008](../errors/program.md#e0008)). Two union types may share the name of a variant. The type expected where the value is written decides which one it is.

## 1.3.4 Type Parameters {#parameters}

A type may take parameters. Each use passes a type for each of them.

```kumiki fragment
type Page(T) = {items: List(T), total: Int}

slot users : Page(Text) = {items: [], total: 0}
```

- As many types are passed as there are parameters ([E0210](../errors/types.md#e0210)).
- Inside the definition, a parameter hides another type of the same name.

## 1.3.5 `nominal` {#nominal}

`nominal` makes a type distinct from others with the same content. It keeps units and ids from being mixed up.

```kumiki invalid E0201
type UserId = nominal Text
type PostId = nominal Text

fn author(id: PostId) -> UserId = id
```

Both `UserId` and `PostId` hold a `Text`, and neither can be assigned to or compared with the other.

A nominal type and its content are assignable as they are.

| Assignment | Allowed |
|---|---|
| A `Text` to a `UserId`, a `UserId` to a `Text` | yes |
| A `UserId` to a `PostId` | no ([E0201](../errors/types.md#e0201)) |
| With `type Admin = nominal UserId`, an `Admin` to a `UserId` | yes |
| With `type Admin = nominal UserId`, a `UserId` to an `Admin` | no ([E0201](../errors/types.md#e0201)) |

Arithmetic on a `nominal Int` gives an `Int`. A value that has become its content type is assignable to another nominal type.

```kumiki fragment
type Yen   = nominal Int
type Cents = nominal Int

fn to-yen(c: Cents, rate: Int) -> Yen = c * rate
```

## 1.3.6 Refinements {#refinement}

`where` adds a condition on the value to a type. The conditions are the ones in this table. A program cannot define its own.

| Condition | Holds for | On |
|---|---|---|
| `nonempty` | a text of one character or more | `Text` |
| `len-eq(N)` | exactly N characters | `Text` |
| `len-lt(N)` | fewer than N characters | `Text` |
| `len-gt(N)` | more than N characters | `Text` |
| `email` | the form `local@host`, where `host` contains a `.` | `Text` |
| `url` | a URL with a scheme and a host, such as `https://kumikijs.dev` | `Text` |
| `uuid` | 8-4-4-4-12 hexadecimal digits | `Text` |
| `regex("…")` | a text the regular expression matches as a whole | `Text` |
| `between(A, B)` | A or more, and B or less | `Int` `Float` `Time` |
| `positive` | more than 0 | `Int` `Float` `Time` |
| `negative` | less than 0 | `Int` `Float` `Time` |
| `one-of(a, b, …)` | one of the values listed | `Text` `Int` `Float` `Time` |

```kumiki fragment
type Percent  = Int where between(0, 100)
type Username = Text where len-gt(2) where regex("[a-z0-9]+")
type Signup   = {name: Username, email: Text where email}
```

- With several `where`, a value has to meet every condition.
- A condition may also be on a field of a record, or on a type inside a list, an `Option` or a variant.
- A condition that does not suit the type, one that no value meets (`len-lt(0)`) and a malformed regular expression are [E0804](../errors/types.md#e0804).

Conditions are checked at run time, as a `reducer` writes to a `slot`. Writing a value that does not meet them takes back every change of that reducer ([Committing writes](./reducers.md#commit)). For the value of an input, see [Validation](../forms/validation.md).

A condition does not affect assignability. An `Int` passes the type check where a `Percent` is written, and its range is checked at run time. There are two exceptions.

- A statement that writes a literal the condition refuses is [E0247](../errors/types.md#e0247) at compile time.
- The initial value of a `slot` is not checked, so a form can start empty: `slot name : Text where nonempty = ""`.

## 1.3.7 Assignability {#assignability}

A value has the type that is expected where it is written, or one that is assignable to it by these rules. Otherwise it is [E0201](../errors/types.md#e0201).

| Type of the value | Assignable to |
|---|---|
| `Int` | `Float` |
| `T` | `T where …`, `nominal T` |
| `nominal T` | `T` |
| A record type | A record type with exactly the same field names, each of whose types accepts the field's |
| A union type | A union type that has all of its variants |
| `List(A)`, `Option(A)` and so on | `List(B)`, `Option(B)` and so on, when `A` is assignable to `B` |

Types with different names and the same shape are assignable: a value of `type A = {x: Int}` may be written to a slot of `type B = {x: Int}`. Use [`nominal`](#nominal) to keep them apart.

A `Text` and a number are never converted automatically. Write the [conversion](../stdlib/functions.md#conversion): `n.show`, `Int.parse(t)`.

## 1.3.8 Recursive Types {#recursion}

A type may use itself in a field or a variant.

```kumiki fragment
type Tree = {label: Text, children: List(Tree)}
```

A definition that never reaches a content, such as `type A = A`, is [E0009](../errors/types.md#e0009).

## 1.3.9 Names That Cannot Be Defined {#reserved-names}

A program cannot define a type with one of these names ([E0231](../errors/types.md#e0231)).

| Kind | Names |
|---|---|
| [Primitive types](../stdlib/types.md#primitives) | `Text` `Int` `Float` `Bool` `Unit` `Bytes` `Time` `File` `EffectId` |
| [Generic types](../stdlib/types.md#generics) | `List` `Map` `Set` `Option` `Result` `Tuple` `Stream` |
| [Types whose values the runtime makes](../stdlib/types.md#domain) | `Route` `PanicInfo` `RouteErrorInfo` `HttpError` `HttpResponse` `HttpStatus` `HttpBody` `ServerEvent` `SocketError` `Decoder` `IndexRange` `Duration` `FormValue` |

The [other types of the standard library](../stdlib/types.md#domain) (`Email` `Url` `Uuid` `FormData`) may be defined by a program, whose definition then wins.
