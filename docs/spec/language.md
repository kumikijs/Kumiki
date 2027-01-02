# Language Core Specification

The seven kinds of definition a Kumiki program is made of, plus the expressions, statements and patterns they share. [§1.1](#_1-1-overall-program-structure) gives the shape of a whole program; after that, read the layer you are about to write.

## 1.1 Overall Program Structure

A Kumiki program is a **set of 7 kinds of definitions**. Which file holds a definition means nothing to the program ([§1.1.2](#_1-1-2-the-files-of-a-program)); what tells two definitions apart is their layer and their name:

```
(layer, name, body)
```

The program is this text. `kumiki view` prints one definition of it, under its qualified name `<layer>.<name>`, and `kumiki view --hash` a hash of what the definition says, which a rename leaves as it was ([AI Editing](./ai-edit.md)).

```
program     ::= definition*
definition  ::= type-def | slot-def | effect-def | reducer-def | tile-def | fn-def | app-def
```

Definitions are unordered and may be forward-referenced. The compiler performs a topological sort.

### 1.1.1 List of Layers

| Layer | Role | Purity |
|---|---|---|
| `type` | Types / schemas | Pure |
| `slot` | Named global state | Pure initial value |
| `effect` | Pure record value representing a side effect | Pure (execution is separate) |
| `reducer` | message → slot change + effect emit | Pure (over the slot set) |
| `tile` | Pure projection from slot → UI tree | Pure |
| `fn` | Auxiliary pure functions | Pure |
| `app` | Application entry | Declaration |

These seven are the **logic/data/UI core** — what an author must learn to express behavior. Kumiki also has **auxiliary presentational/meta definitions** that sit alongside the seven without expanding that core: `theme` ([Design Tokens](./style.md#_4-2-design-tokens)), `motion` ([The motion definition](./style.md#_4-9-1-the-motion-definition)), and `test` ([Testing](./testing.md)). They are real top-level definitions but are not counted among the seven layers; the production-grammar EBNF above lists only the core.

### 1.1.2 The Files of a Program

A program is written in one `.kumiki` file, or in several. Several are a **directory whose name ends in `.kumiki`**: the program is every `.kumiki` file in it, at any depth.

A file is left out when its name, or the name of a directory it is in there, starts with `.`: editors and operating systems keep their lock and backup files under such names. A symbolic link stands for the file or the directory it leads to, and one that leads to nothing is left out as well.

```
app.kumiki/
├── app.kumiki
├── theme.kumiki
└── tasks/
    ├── task.kumiki
    └── filter.kumiki
```

A file is not a module. The files make up one set of definitions, as if they were written in one file:

- **One namespace.** A definition is visible in every file by its name, and nothing imports or exports it. Moving a definition to another file changes no reference to it and no hash.
- **No file is special.** The `app` can be in any of them, and the names of files and directories say nothing to the compiler. How the definitions are divided is up to the author.
- **A definition is whole in its file.** A definition, a string or a comment does not go on into the next file.
- **A name is declared once in all of them.** A second definition of a name in its layer is [E0007](./errors.md#e0007-duplicate-definition) and a second `app` is [E0004](./errors.md#e0004-duplicate-app), each reported at the later one with the place of the first.
- **The files are read in the order of their paths**, compared by UTF-16 code unit. That is the definition order wherever one is observable, such as two reducers of one trigger ([§1.6.4](#_1-6-4-invariants)).

A diagnostic's position is the file, as a path from the directory, and the line and column in it: `tasks/task.kumiki:3:5`.

Everything that takes a `.kumiki` file takes such a directory in its place: the CLI's verbs, the MCP tools' `path` ([AI Editing §9.10](./ai-edit.md#_9-10-filesystem-compatibility-layer)) and an `import` through the Vite plugin ([Runtime §10.8.1](./runtime.md#_10-8-1-vite-plugin-kumikijs-vite)). A file that belongs to the program goes beside the directory as it would beside the file (`app.scenario.json` beside `app.kumiki`), and a path the program itself writes, such as the `load` of an [`episode-test`](./testing.md#_8-6-episode-replay), is one from the directory.

A directory whose name does not end in `.kumiki` is not a program, so that a mistyped path is refused rather than read as the program of whatever `.kumiki` files are under it.

The compiler takes a program as one text. `joinFiles` of `@kumikijs/compiler` makes the text of several files, and `readProgram` of `@kumikijs/compiler/node` reads a path's; the text of one file is that file's.

---

## 1.2 Lexical

```
identifier  ::= [a-zA-Z][a-zA-Z0-9_-]*           ; max 32 characters, longest munch
qname       ::= identifier ('.' identifier)*     ; dot-separated fully qualified name
cap-name    ::= identifier ('.' cap-segment)*    ; a capability, whose segments name nothing in this language
cap-segment ::= identifier | keyword             ; so `telemetry.out` is a capability, not a syntax error
literal     ::= number | string | bool | unit
number      ::= int | float
int         ::= '-'? [0-9]+
float       ::= '-'? [0-9]+ '.' [0-9]+           ; the digits after the point are required
string      ::= '"' (escape | non-quote-char)* '"'
escape      ::= '\\' ('n' | 't' | 'r' | '"' | '\\' | 'u{' hex+ '}')
bool        ::= 'true' | 'false'
unit        ::= '()'
tuple       ::= '(' expr ',' expr (',' expr)* ')'  ; the value a Tuple types
comment     ::= '#' until-eol                    ; single-line comment only
```

**A number literal is an `Int` or a `Float` by how it is written.** An `int` is an `Int` and a `float` is a `Float`, whatever number JavaScript reads it as: `1.0` is a `Float`, and so is `0.99999999999999999`, which is read as `1`. That holds outside expressions too, where a definition takes a whole number: an effect's `retry=` count, the number of a `duration` such as `300ms` (a `retry=` delay, a `debounce` or `throttle` window, a `timer` interval), a `property-test`'s `count`, a `motion`'s `duration` and `iteration`, and the length a refinement such as `len-lt` takes are each an `int`, so `1.0` is refused in each with the error `0.5` gets there.

**A comma may follow the last item of every comma-separated list**, whatever its brackets: arguments, binds, record and Map literals, types, a props block, a theme, `caps`, `routes` and `init`. The grammar writes such a list as `item (',' item)*` and leaves that comma out. A comma with no item before it, as in `[1,,2]` and `[,]`, is a parse error, and so is `(1,)`, since a tuple has two values or more.

**`-` is both an identifier character and subtraction, and longest munch decides.** `page-size`, `base-url`, `on-401` and `count-1` are one name each, which is why subtraction between a name and a literal is written `count - 1`.

::: details Every spacing of `count-1`, and what an unresolved one reports
A `-` continues the identifier when an identifier character follows it, and ends it otherwise. `count- 1` is also subtraction, because there the `-` has nothing to continue into; `count -1` is subtraction because the space ended the name before the `-` was reached at all. A name written `count-1` that resolves to nothing is [E0103](./errors.md#e0103-undef-ref-undef-slot), and its message says so.
:::

**An expression reads a capitalised name as a variant, so a value's name starts lowercase.** That is every name an expression reads a value by: a `slot`, a `fn`, its parameters, a `let`, a `for` variable, a `for-all` name, and a bind of a pattern or an effect trigger. With `fn f(A: Int) -> S = A`, the body is the variant `A` and never the argument, so the parameter is [E0130](./errors.md#e0130-capitalised-bind) where it is written. A tile, a reducer, an effect and a type are named where only they can be, in either case.

**A negative literal's `-` touches its digits.** `-1` and `-40.0` are literals. Where the grammar takes only a literal — a refinement argument, a duration, a retry count or factor, a `theme` or `motion` value, a property-test `count` — `- 1` is a parse error at the `-`, whose message gives the literal to write. In an expression, `- 1` is unary `-` applied to `1`, which is `-1`. The literal is one operand, so a member is read of the negative number: `-5.abs` is `5`, and `-x.abs` is the `.abs` of `x`, negated ([§1.2.1](#_1-2-1-operators)).

**A `#` with whitespace on either side of it always starts a comment.** It is the selector operator ([§1.6.1](#_1-6-1-syntax)) only in the tight form `SaveBtn#new`.

::: details The exact condition, and where a `#` still comments
A `#` is the selector operator only when the character before it ends a value — an identifier character, or a closing `)` / `]` / `}` — *and* the character after it begins an identifier. Everywhere else, including `#TODO` at the start of a line and `= 0# how many`, it runs to the end of the line. A `#id` fragment therefore begins with a letter or `_`, which is what `tile-ref` already required.
:::

::: details Positions — line terminators, UTF-16 columns, and the BOM
A line is terminated by `\n` or `\r\n`; a lone `\r` is whitespace inside a line. A column counts UTF-16 code units, so an astral character advances it by two — the same convention the Language Server Protocol uses, and the one every consumer of a Kumiki position needs, since a patch splices a source line at `column - 1`. A leading byte-order mark is whitespace for the same reason: it is not part of the text, but it is part of the string being spliced, so it takes a column.
:::

### 1.2.1 Operators

```
:=  =  ==  !=  <  >  <=  >=
+  -  *  /  %  ->
&&  ||  !            ; bool operators
&                    ; alias of `&&` (for ease of porting from other languages)
|                    ; type union / match arm separator (not bool OR — use `||`)
(  )  {  }  [  ]  ,  ;  :  .  #
```

**Notes on bool operators**:
- Short-circuit AND: `&&` (recommended) or `&` (alias, internally identical)
- Short-circuit OR : `||` (recommended) or `|` (alias, but with a heuristic to avoid collision with match arms)
- When writing `|` as bool OR, if what follows it is "**pattern + `->`**" — `_`, a variant or binding name, `Variant(binds)`, or a tuple, then `->` (i.e. the start of a match arm) — the parser treats it as an arm separator: no expression continues with `->`, so only an arm can begin there. If any other expression follows, it is interpreted as bool OR, so `a | b`, `a | b.c` and `a | f(x)` are bool ORs. As a safe measure, use `||` when in doubt.

**Precedence**, tightest first. The operators of one row group from the left, a prefix from the right, and parentheses group anything else:

| Operators | Example | Read as |
|---|---|---|
| a literal, a negative one's `-` included | `-5.abs` | `(-5).abs` |
| `.member` `.member(…)` `[…]` | `-x.abs` | `-(x.abs)` |
| prefix `-` `!` `not` | `-x * y` | `(-x) * y` |
| `*` `/` `%` | `a + b * c` | `a + (b * c)` |
| `+` `-` | `a - b + c` | `(a - b) + c` |
| `==` `!=` `<` `>` `<=` `>=` | `a + b < c` | `(a + b) < c` |
| `&&` `&` | `a < b && c` | `(a < b) && c` |
| `\|\|` `\|` | `p \|\| q && r` | `p \|\| (q && r)` |

### 1.2.2 Reserved Words

```
type  slot  effect  reducer  tile  fn  app  test
nominal  where  when  for  in  let  if  then  else  match  with
on  do  emit  cap  out  policy  retry
true  false
fresh  self  now  null
```

`null` is reserved but **prohibited in programs**: written where an expression goes it is [E0235](./errors.md#e0235-null-value), and it names no record field ([§1.9](#_1-9-expression-language)). A value that may be absent is an `Option`, and `None` is its absence.

`true`, `false` and `now` are each a whole value, and take no parentheses. Wherever one may be written, in an expression or as the `true` or `false` that a clause such as `scroll-restoration` reads, writing it with parentheses (`now()`, `now(1)`, `true()`) is a parse error at the `(`, whose message names the keyword and says to write it bare. `Time.now()` is the call written with its type's name ([Standard Library §2.4.2](./stdlib.md#_2-4-2-time)). `null()` is the same parse error, and its message says `null` is not a value either.

### 1.2.3 Design Decisions

- **Indentation-independent**: leading whitespace is ignored
- **Newline is the statement separator**: only inside `do=` can `;` join multiple statements
- **Identifiers are at most 32 characters**
- **An expression, type, pattern or tile tree is at most 256 levels deep**: past that the parser reports a positioned error. One feature example nests `for`s that deep; no other program in the examples or benchmarks comes near it.
- **A tile tree stays within 256 levels once its user tiles are inlined**: code generation inlines every call to a user tile, so tiles that call each other add their depths up. Past the limit the checker reports [E0237](./errors.md#e0237-tile-depth) at the call where the tree goes over.
- **Multi-line comments prohibited**
- **Macros prohibited**

::: details What the 256-level limit is measured against
A construct that contains itself — a parenthesised expression, a list, a record, an `if`, a statement body, a tile call, a `for`, `when` or `match` in a tile, a tuple pattern, a type application, a theme record — may not nest further, and neither may a left-associative chain build more than that many nodes (`1 + 1 + 1 + …`, `x.trim().trim()…`, a run of `not` or `-`, the `where`s written on one type expression, the `.field` / `[index]` steps of an assignment target). The two count together. Each step of a chain is a node over everything the chain has read before it, so whatever an earlier operand holds — a parenthesised chain, an index that is an index chain of its own, a type application whose argument carries `where`s — sits one level further down for every later step: the steps of the two chains in `1 + (1 + … + 1) + 1 + …` add up rather than each counting alone. A binary operator's right operand sits a level under its operator, and a run's first `where` is a node over the type it follows, as each later one is. Parentheses build no node, so a parenthesised operand counts only for what it holds. The limit is on the resulting tree, not on how the parser reached it: every stage after the parse walks that tree by recursion, so a chain parsed by a loop still exhausts the stack downstream. The module the compiler emits nests along with the tree. A `for` in a tile is one call and one function there, so a definition that nests `for`s as deep as the limit allows still loads on a stack as small as the one V8 has on Windows.
:::

::: details How the inlined tile tree is counted
The parser sees one definition at a time. The module code generation emits nests as deep as the tile tree with every user tile's body inlined at its call, and nothing else bounds how deep that goes: a chain of definitions, none of them deep, adds up to a module a JavaScript engine refuses to load. So the same bound holds for that tree, counted in tile levels:

- a tile's own body counts as the parser counts it against the limit on one definition, above: its calls and its `for`, `when`, `if` and `match`, and the expressions written in it too;
- a tile named by a bare identifier (`column(sidebar)`) counts as a call to it;
- a user tile's body hangs one level below its call, and one more for each wrapper code generation puts around it: one when the call passes an argument, and one when it is keyed, by a `{key: …}` it writes or by the `for` that renders it (through any `when` / `if` / `match` between them, though not from inside a builtin's children). A child of a container that is keyed by its place there ([§10.3.10](./runtime.md#_10-3-10-stable-tile-identity)) is wrapped too, which puts every user tile in that child one level further down;
- an `error-boundary` is a level of its own: it wraps every call of the tile that declares it, with that tile's body and the fallback's body both beneath it.

Siblings do not add up — a tree is as deep as its deepest path. A chain `tile T0 = column(T1)`, `tile T1 = column(T2)`, … is two levels a link, so with `text("leaf")` at its end 127 links fit; a chain of keyed calls passing an argument is three levels a link, and one a `for` renders, passing an argument, four. A `tile-test`'s expected tree is inlined where the test is compiled, so it is held to the same bound. A `sub-routes` child is not inlined (the router renders it through `route-outlet`), so it does not count toward its parent's tree.
:::

---

## 1.3 Type Layer (`type`)

### 1.3.1 Syntax

```
type-def    ::= 'type' identifier ('(' type-param (',' type-param)* ')')? type-tag? '=' type-expr
type-param  ::= identifier
type-tag    ::= 'tag' '=' text-literal
type-expr   ::= primitive
              | nominal-type
              | record-type
              | union-type
              | generic-type
              | refinement-type
              | identifier
              | type-app

primitive   ::= 'Text' | 'Int' | 'Float' | 'Bool' | 'Unit' | 'Bytes' | 'Time' | 'File' | 'EffectId'
nominal-type ::= 'nominal' type-expr
record-type ::= '{' field (',' field)* '}'
field       ::= field-name ':' type-expr ('=' expr)?   ; §1.9
union-type  ::= '|'? variant ('|' variant)+ | '|' variant
variant     ::= identifier ( '(' type-expr (',' type-expr)* ')' )?
generic-type ::= identifier '(' type-expr (',' type-expr)* ')'
type-app    ::= identifier '(' type-expr (',' type-expr)* ')'
refinement-type ::= type-expr 'where' pred-expr
pred-expr   ::= identifier ('(' literal (',' literal)* ')')?
```

The first variant may have a `|` in front of it like the others, so each can stand on a line of its own. A union of one variant is written with it: `type Id = | Only(Int)`.

A `variant` is an identifier, and a primitive's name is one: in `type SortBy = Name | Time | Size`, `Time` is a variant of `SortBy` with no payload, written as a value, a pattern and an operand of `==` the way `Name` is. Read as a type on its own, a primitive's name means the primitive, in that program too: `type Stamp = Time` is an alias of the primitive, and `Time` as a slot's type, a payload (`At(Time)`), a record field's type or a type argument (`Option(Time)`) is the primitive itself. `Time.parse(t)` is the conversion of [stdlib §2.4.3](./stdlib.md#_2-4-3-type-conversion) beside a variant named `Time`. An alternative is a variant wherever the union is written, so `Int | Text` is two variants without a payload, not "an Int or a Text"; to carry a value, give each one a payload: `I(Int) | T(Text)`. A value of the type a payload-less variant is spelt like (`slot t : Time | Unset = now`) is [E0201](./errors.md#e0201-type-mismatch), or [E0216](./errors.md#e0216-unknown-variant) where the value is a variant of that type, and the message says the name is a variant there.

Where no type is declared — a `let`, an operand, a `latest-per-key` key — a variant whose tag is not `Some`, `None`, `Ok` or `Err` is a value of the one union that declares its tag: with `type Pt = Pt(Float) | Origin`, `Pt(1.5)` and `Origin` are both `Pt`s. A generic union is applied to what the payloads written make its parameters, and a parameter they leave open, or give types that do not meet, is undecided: with `type Tagged(A) = Tag(A) | Untagged`, `Tag(1.5)` is a `Tagged(Float)` and `Untagged` a `Tagged(?)`. A tag only a standard-library union declares is a value of that union the same way: `Json(1.5)` is an `HttpBody(Float)`. A tag that two or more unions declare, the standard library's counted, is a value of the union of that variant alone, carrying the payloads written: beside `type Mark = Hit(Float) | Miss` and `type Shot = Hit(Float) | Wide`, `Hit(1.5)` is the union `Hit(Float)`, and with `type Cell = Empty | Full(Int)`, which shares `Empty` with `HttpBody`, `Empty` is the union `Empty`. It has the members a union has, so `.value` on it is [E0108](./errors.md#e0108-undef-member). It lands in each union whose variant of that tag has as many payloads, each one's type admitting the payload written: `Hit(1.5)` lands in a `Mark` slot and a `Shot` slot alike, while an `Int` slot, or a union whose `Hit` carries a `Text`, is [E0201](./errors.md#e0201-type-mismatch). A `match` on it reads it as that union while every arm's tag is the variant's; once an arm names another tag, it reads it as the first union that declares every arm's tag and holds the value, the program's in the order it writes them and then the standard library's, a generic one applied to what the payloads written make its parameters, and the arms have to cover that union; when no union does, it stays the union of that variant, and an arm naming another tag is [E0209](./errors.md#e0209-pat-unknown-variant). A member's argument that goes where such a value is — the item of a `push` or `contains`, the value of an `insert`, the items of a `concat`, a `get-or`'s default — reads it the same way when the argument names another tag: the List, Set, Map, `Option` or `Result` holds the first union that declares the argument's tags too and holds the value, so the argument is checked against that union and the result is typed by it; when no union does, it holds an undecided type. With `Cell`, `[Empty].push(Full(1))` is a `List(Cell)`. A variant written with a number of payloads that no union declaring its tag gives it is [E0213](./errors.md#e0213-call-arity-mismatch) there, as it is where a type is declared, and has no type. A primitive's name written alone, such as `Text`, is not reported, since it is as much the primitive's name as `HttpBody`'s tag, and has no type either. Nor is the payload count of a variant passed to a function that is not defined ([E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier)), since the call may have meant a type there, as `Decoder.Json(Pt)` does. Where a type is declared, that type decides which union a variant is; [§1.3.2](#_1-3-2-built-in-generic-types) says how `Some`, `None`, `Ok` and `Err` are read.

`refinement-type` is recursive, so a type may carry **more than one** `where`, and the predicates **conjoin**: a value is accepted only when every one of them holds.

```kumiki fragment
type Handle = nominal Text where len-gt(3) where len-lt(7)
```

A `Handle` is longer than 3 characters **and** shorter than 7. The predicates are read through the chain a type denotes ([§1.3.6](#_1-3-6-invariants), inv. 1), so they accumulate over a name as well as over one expression: on `type Short = Text where len-lt(7)`, `type Handle = nominal Short where len-gt(3)` carries both. A generic that hands its parameter back is a link of the same chain (inv. 2): on `type NonEmpty(T) = T where nonempty`, `NonEmpty(Short)` carries `len-lt(7)` and then `nonempty`.

A value that fails is reported against the **first predicate it fails**, taking them **in the order the chain is read, from the base outward**. Inside one type expression that is the order they are written; across names it is the order the declarations lead through — `Short`'s `len-lt(7)` comes before `Handle`'s own `len-gt(3)` because `Short` is what `Handle` is declared over, wherever in the file either definition sits. That is the predicate the rejection names when a write discards a reducer's batch ([batching](./runtime.md#a-batch-commits-all-or-nothing)) and the one whose message the `error` tile renders ([Error Display](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)).

A `type-param` names a type, not a type constructor, so it takes no type arguments: `T(Int)` in the body of `type H(T) = …` is [E0210](./errors.md#e0210-type-arity-mismatch). A parameter shadows a top-level name of the same spelling ([§1.3.6](#_1-3-6-invariants), inv. 5), so `List(Int)` in the body of `type H(List) = …` is the same mistake.

### 1.3.2 Built-in Generic Types

```
Map(K, V)
Set(T)
List(T)
Option(T)         ; None | Some(T)
Result(T, E)      ; Ok(T) | Err(E)
Tuple(T1, ..., Tn) ; n >= 2
```

A program's own union may name a variant `Some`, `None`, `Ok` or `Err`. Variant names are identifiers ([§1.3.1](#_1-3-1-syntax)) and none of the four is reserved ([§1.2.2](#_1-2-2-reserved-words)), so `type Health = Ok | Degraded | Down` is a union like any other. Where a type is declared — a slot, a parameter, a `fn`'s result, and each field or item of a literal written there — that type decides which tag a value is. Where nothing declares one — a `let`, and any literal it binds — one of these four is an `Option` or a `Result`, whose members, operators and fragments it has. It is also a value of each union the program writes, in a `type` or inline in any type, with a variant of the same name and as many payloads, each one's type admitting the payload written. `Some`, `Ok` and `Err` carry one payload and `None` carries none, so where no union of the program's gives the tag another count, a bare `Some` there is [E0213](./errors.md#e0213-call-arity-mismatch). A generic's parameter admits any payload, and the applied type, such as `Box(Int)`, checks it where the value lands. The value fits where it lands if either reading does: `let next = Ok` followed by `health := next` writes `Health`'s `Ok`, exactly as `health := Ok` does, and the same `next` written into an `Int` slot is E0201. `Health`'s `Ok` carries nothing, so `let r = Ok(1)` lands only where a `Result` does; beside `type Outcome = Ok(Int) | Fail` it lands in an `Outcome` slot and a `Result(Int, Text)` slot alike. An `if` or a `match` lands in such a union only when each of its branches is a tag that union holds or a value of that union. A `match` on such a value reads it as its `Option` or `Result` unless an arm names a tag that type lacks. Then it reads the value as the first union the program writes that declares every arm's tag and holds the value, and the arms have to cover that union.

### 1.3.3 Registered Refinement Predicates

```
nonempty
len-eq(N)         len-lt(N)         len-gt(N)
between(A, B)
positive          negative
email             url               uuid
regex("pattern")
one-of(v1, v2, ...)
```

Every one of them is a **runtime check**: the value is tested on its way into the slot, and a write that fails it is refused ([Forms §5.6](./forms.md#_5-6-validation-strategy), [Runtime §10.3.3](./runtime.md#_10-3-3-batching)). What each one tests:

| Predicate | Holds when | Arguments |
|---|---|---|
| `nonempty` | the value is text with at least one character | — |
| `len-eq(N)` / `len-lt(N)` / `len-gt(N)` | the text's length is `= N` / `< N` / `> N` | one whole number, zero or more |
| `between(A, B)` | the value is a number and `A <= v <= B`, both ends included | two numbers, `A` not above `B` |
| `positive` / `negative` | the value is a number and `v > 0` / `v < 0` — zero is neither | — |
| `email` | the text is `local@host`, the host carries a dot, and neither part holds whitespace or a second `@` | — |
| `url` | the text is absolute — a scheme, `://`, then a host: `https://kumiki.dev`, not `kumiki.dev` | — |
| `uuid` | the text is the 8-4-4-4-12 hexadecimal shape, any version, either case | — |
| `regex("p")` | `p` matches the value **whole**: the pattern is anchored at both ends, so `regex("[0-9]{4}")` refuses `"AB1234"` | one text literal that compiles as a pattern |
| `one-of(v1, ...)` | the value is one of the listed literals | at least one literal |

A predicate is checked **wherever in the type it is written**, not only on the type itself: a record field, a union variant's payload, and a container's element (`List` / `Set` members, `Map` keys and values, `Option`'s `Some`, `Result`'s `Ok` / `Err`, a `Tuple`'s members) are positions of the value, and a value is accepted only when every predicate holds at every position it has. On

```kumiki fragment
type Contact = {email: Text where email, age: Int where between(0, 120)}
slot form : Contact = {email: "ada@example.com", age: 36}
```

`form.email := "nope"` is refused exactly as `form := {email: "nope", age: 36}` is, and so is `age := 999` by way of either. The positions nest and recurse — `List(Contact)`, a recursive `type Tree = {label: Text where nonempty, kids: List(Tree)}` — and the check walks the value, which is finite. A place that holds what the slot's declared default holds there is not refused ([Runtime §10.3.3](./runtime.md#a-write-may-put-the-default-back)). A refused value is reported against the first predicate it fails, fields in declaration order, with the **path** to where it failed: `(email at .email)`, `(nonempty at .kids[1].label)`, `(nonempty at .Found)` for a variant's payload, `(len-lt(6) at [1])` for a list element. The `error` tile renders that predicate's message ([Forms §5.7.1](./forms.md#_5-7-1-refinement-violation-of-an-individual-field)).

A path is the list of steps from the slot's value inward — `RefinementFailure.path` in the runtime — and the report writes each step this way:

| Step | Written | Position |
|---|---|---|
| a field | `.email` | a record's field |
| an index | `[1]` | a `List` element, a `Tuple` member |
| a variant | `.Found`, `.Pair[1]` | a union / `Option` / `Result` payload, by index when the variant carries several |
| a key | `.keys["k"]` | a `Map` key itself |
| an entry | `["k"]` | the `Map` value stored under `k`, as Kumiki's own index reads it |
| a member | `{"x"}` | a `Set` member |

A key, an entry and a member hold the value as the key type reads it, so an `Int` key is `[3]` rather than `["3"]`. The written form is for reading: the steps are distinct values, so a `Map` key is never mistaken for a field named `keys`, nor an entry under `1` for a list index.

Each position checks the value's shape before its predicates: a record and a `Map` are objects, a `List` and a `Tuple` arrays, a union / `Option` / `Result` value one of its variants. A value of the wrong shape there — a decoded `{}` where a list belongs, a payload missing a field — answers the position's predicates `false`, as the paragraph below says of any predicate, and is reported against the first of them.

Two positions are not walked. A `Set` member whose type does not come back out of the key the runtime stores it under — a type parameter, or `Bytes` — is not checked; a text, number or boolean member does, and so does a record, a variant or a tuple, which is stored as its JSON (`Set({n: Text where nonempty})` is walked). And a generic that applies itself to a growing argument (`type T(A) = {v: A, next: Option(T(List(A)))}`) is a new type to lower at every level, so a slot whose refinement lies along one more than 32 levels deep is [E0803](./errors.md#e0803-unimplemented-refinement) at build time rather than a check that stops partway. Distinct named types nest to any depth.

A predicate is a question about a value, so a value of the wrong shape answers it with `false` rather than raising: `positive` on text is false, and so is `nonempty` on a number. Written over a base of the wrong shape, then, a predicate refuses every value the slot can hold — `Text where positive` — and that is [E0804](./errors.md#e0804-refinement-args-invalid). The `len-*` family, `nonempty`, `email`, `url`, `uuid` and `regex` need `Text`; `between`, `positive` and `negative` need `Int`, `Float` or `Time`; `one-of` compares strictly, so its literals need a `Text` base when they are text and an `Int`, `Float` or `Time` one when they are numbers. A generic's parameter is judged where the generic is applied: `type NonEmpty(T) = T where nonempty` is fine, and `NonEmpty(Int)` is E0804.

The set is closed, and a name outside it is a parse error. The arguments are checked too — a bound that is text, a fractional or negative length, `len-lt(0)` (shorter than every text), a pattern that does not compile, a range with nothing in it are all [E0804](./errors.md#e0804-refinement-args-invalid), because a refinement no value can satisfy and one every value satisfies are the same defect. A registered predicate the toolchain does not lower is [E0803](./errors.md#e0803-unimplemented-refinement) at build time rather than a check that silently passes.

Arbitrary Boolean predicates are prohibited. Reason: if the AI is forced to write proofs, the debugging loop breaks down.

#### The key of a union's tag in JSON {#the-key-of-a-union-s-tag-in-json}

An API that sends one of several records usually says which under a key of the record itself: `{"type": "Email", "address": "ann@example.com"}`. A union's definition names that key with `tag=`:

```kumiki fragment
type Contact tag="type" = Email({address: Text})
                        | Phone({number: Text, country: Option(Text)})
                        | Nowhere
```

`Decoder.Json(Contact)` reads that object as `Email({address: "ann@example.com"})`, and `Json(c)` sends it back so; `Nowhere` is `{"type": "Nowhere"}` ([the JSON of a value](./http.md#the-json-of-a-value)). Nothing else reads `tag=`: inside the program a `Contact` is written, matched, shown and compared as it would be without one, and a union without one is assignable to it on the same terms.

The variant's fields stand beside the tag, so each variant carries one record (through any alias, `nominal` or `where`) or nothing, no such record has a field of the tag's name, and `tag=` is written on the definition that lists the variants. The key is any text but `""` and `_tag`, the one the runtime marks a variant with. Anything else is [E0248](./errors.md#e0248-invalid-union-tag). A payload that is no record is given a name by wrapping it: `Circle({r: Float})`, not `Circle(Float)`.

#### A field's default {#a-field-s-default}

A field can say what it is read as when a value has none of that name. A value stored before the type declared the field then still reads:

```kumiki fragment
type Todo = {id: TodoId, text: Text, done: Bool, starred: Bool = false}
```

`Decoder.Json(Todo)` reads `{"id": "a", "text": "milk", "done": true}` as a `Todo` whose `starred` is `false` ([what `Decoder.Json(T)` checks](./http.md#what-decoder-json-t-checks)). The default stands in for an absent field alone: one that is there and is not of the field's type is refused as it would be without a default, and so is a `null`. It wins over the `None` an absent `Option` field is read as.

Nothing but a decoder reads it. A record literal still writes every field, so a program that adds a field finds every place that builds the record.

A default is part of a `type` definition, at any depth of its right-hand side; a record type written anywhere else takes none. It is evaluated for each record it is read into, and stands on its own as a slot's initial value does ([§1.4.2](#_1-4-2-invariants)): one that reads a slot is [E0304](./errors.md#e0304-derived-slot). It is a value of the field's type, or [E0201](./errors.md#e0201-type-mismatch), and one that the field's `where` refuses is [E0249](./errors.md#e0249-refused-default). A field typed by the definition's own parameter is given one by an expression that has every type, such as `None` for an `Option(T)`.

### 1.3.4 Examples

```kumiki fragment
type UserId    = nominal Text where len-eq(36)
type Email     = nominal Text where email
type Url       = nominal Text where url
type Percent   = nominal Float where between(0.0, 100.0)
type User      = {id: UserId, name: Text where nonempty, email: Email}
type ApiError  = {status: Int where between(400, 599), message: Text}
type LoadResult(T) = Idle | Loading | Loaded(T) | Failed(ApiError)
```

### 1.3.5 Type Canonicalization

Structurally identical types have the same content-hash. Only `nominal` produces a new hash.

A `nominal` type is identified by **the name it is declared under**, so two declarations over one base are two types even when their bodies are identical:

```kumiki fragment
type Cents = nominal Int where positive
type Yen   = nominal Int where positive
```

`Cents` and `Yen` do not accept each other — putting one where the other is required is [E0201](./errors.md#e0201-type-mismatch), and so is `postId := userId` on two `nominal Text where uuid` declarations. **Comparing** them is the same mistake and the same error: `postId == userId` and `cents < yen` are both E0201 ([§1.9.4](#_1-9-4-operator-types)). An alias to a nominal names the same type (`type Money = Cents`), and a `nominal` written inline at a use site declares no name at all, so it is compared structurally like any other type expression.

The identity reaches the call that **mints** one too, which is where an id usually comes from: `TypeName.fresh()` is a `TypeName` and `TypeName.parse(t)` an `Option(TypeName)` ([stdlib §2.4.1](./stdlib.md#_2-4-1-id-generation) / [§2.4.3](./stdlib.md#_2-4-3-type-conversion)), so `postId := UserId.fresh()` is E0201 naming both types, and so is `slot found : Option(PostId) = UserId.parse(t)`. `fresh` mints a uuid, so it is read for the `nominal Text` §2.4.1 scopes it to, and on a qualifier no uuid is a value of — a `nominal Int`, a record, a bare `Int` — the call is [E0802](./errors.md#e0802-unimplemented-function) rather than a value of any type. A qualifier that names no type at all is [E0117](./errors.md#e0117-undef-type), and says nothing about the value either.

A type that carries **no nominal name of its own** meets any nominal declared over it, in both directions. That is what makes `slot c : Cents = 1` legal without a construction form, and arithmetic yields the base ([§1.9](#_1-9-expression-language)), so `c := c + 1` stands.

A nominal declared over another nominal is a **narrowing**, and goes one way only:

```kumiki fragment
type Deep = nominal Cents
```

Every `Deep` was declared a `Cents`, so a `Deep` is accepted where a `Cents` is required; a `Cents` where a `Deep` is required is [E0201](./errors.md#e0201-type-mismatch). `Int` still meets both.

Converting between two unrelated nominals goes through the base they share, and a `fn` is where that is written down — the return type documents the destination, and the body has to have **reached the base**:

```kumiki fragment
fn toYen(c: Cents, rate: Int) -> Yen = c * rate
fn toUser(p: PostId) -> UserId       = p + ""
```

The arithmetic in the first lands on `Int`; the `+ ""` in the second lands on `Text`. The identity body does not compile — `fn toUser(p: PostId) -> UserId = p` is E0201, because `p` is still a `PostId`. Nothing checks that such a `fn` converts anything; it records the intent, and the type of its body is all that is enforced.

A `where` refinement carries no identity of its own — `type Positive = Int where positive` is `Int` — and remains a runtime check ([Forms §5.6](./forms.md#_5-6-validation-strategy)) rather than a compile-time one: on `type Volume = nominal Int where between(0, 11)`, `volume := level` is well typed for any `Int` `level`, and the range is what validation decides. Only a literal written where it can only be refused, `volume := 50`, is reported by `check`, as [E0247](./errors.md#e0247-refused-literal).


### 1.3.6 Invariants

1. **A `type` denotes its body.** An alias (`type A = B`), a `nominal` wrapper and a `where` refinement each stand for the type underneath, so following one has to arrive at a body.
2. **An alias chain must not return to itself.** Following a definition to the next name — through an alias, a `nominal`, a `where`, or a generic that hands one of its parameters straight back (`type Alias(T) = T`) — must not reach a name already on the chain. `type A = A`, and the pair `type A = B` / `type B = A`, denote nothing: there is no body to reach. [E0009](./errors.md#e0009-type-cycle).
3. **The chain ends at a structural type.** A record, a union, a container and a primitive are types in their own right, so nothing written inside one continues the chain.
4. **A recursive type is legal**, and is the accepted form of a type written in terms of itself:

```kumiki fragment
type Node  = {value: Int, next: Node}
type Tree  = {children: List(Tree)}
type Shape = Leaf | Branch(Shape, Shape)
```

Each reaches a structural type before it reaches itself, by invariant 3. Comparing two of them terminates because the relation is read **co-inductively** over the types *as written*: re-entering a pair already being compared answers yes, which is sound because the finite part of the comparison has been checked on the way down. Termination does not depend on the values being finite — `Node` above has none, its `next` being neither optional nor a container — and it is still a legal type.

A generic may apply itself to something other than its own parameters:

```kumiki fragment
type Nest(T) = Flat(T) | Deeper(Nest(List(T)))
```

It reaches a union before it reaches itself, so it is as legal as the three above. Written out it is not finite — each level is a type of its own, `Nest(List(Int))`, then `Nest(List(List(Int)))` — so unfolding two of them never re-enters a pair. Two applications of **one generic** are compared by their arguments instead, each read the way unfolding the body would read that parameter: not at all when no comparison reaches it (the body never names it, or names it only as an argument that the applied generic, itself included, leaves unread); by its normal form, every alias and nominal at its head stripped, where the parameter is itself the inner type of a `nominal` (`type Tagged(T) = nominal T` compares `Tagged(Yen)` with `Tagged(Cents)` as `Int` with `Int`, while `type Tag(T) = nominal {v: T}` compares `T` as written); and as written otherwise. A parameter read in more than one way is read the strictest way. So `Nest(Int)` is accepted where `Nest(Int)` or `Nest(Float)` is required and refused where `Nest(Text)` is — the answers unfolding gives for a regular generic such as `type Box(T) = Empty | Full(T)`.

Every other comparison that unfolds an application of a generic — two different generics, or a generic against a type that is not one — unfolds both sides. A generic **nests a parameter deeper** when following where its parameters are handed, through the generics its body applies, leads back to one of them inside a larger argument, as `Nest` hands `T` back as `List(T)`. Unless a side applies such a generic, the comparison reaches finitely many pairs as written and ends at a repeated pair, however its generics swap or rotate their parameters. Where a side does, re-entering that pair of heads (the names applied on the two sides) on the way down, with a larger combined size than when it was last entered, counts once against the pair. One comparison, every field and payload included, counts at most 64 such re-entries for each pair of heads, and follows none past the 64th; a re-entry that did not grow never counts. A mismatch met by then is a mismatch as anywhere else. With none met, the answer is **unproven**: the value is taken as fitting and [W0220](./errors.md#w0220-unproven-type-match-warning) says so at the value. The branches of an `if` or a `match` and the items of a literal that such an answer joins have the first one's type, and it is said at the others. The order of the fields can decide which it is: a field whose comparison never ends spends its pair's count, and a mismatch that a later field reaches only by re-entering that pair is then not met.

5. **A type parameter is scoped to its definition** and shadows a top-level definition of the same name: in `type Alias(Cents) = Cents` the body is the parameter, whatever `Cents` is declared elsewhere. A primitive's name is the exception: it is read as the primitive wherever a type is written, so in `type Box(Int) = {v: Int}` the field is an `Int`.
6. **A type name that already means a type in every program is not the program's to declare.** Three groups of names do: the primitives (the `primitive` names of [§1.3.1](#_1-3-1-syntax)), the built-in generic types ([stdlib §2.1.2](./stdlib.md#_2-1-2-generic-types)), and the ten domain types whose values the runtime or the standard library supplies — `PanicInfo`, `RouteErrorInfo`, `Route`, `HttpError`, `HttpStatus`, `Duration`, `FormValue`, `Decoder`, `HttpBody` and `IndexRange` ([stdlib §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)). `type Int = …`, `type Option = …` and `type PanicInfo = …` are [E0231](./errors.md#e0231-reserved-type-name), every use of the name keeps its built-in meaning, and a program's own type takes a name of its own (`type AppPanic = …`, `type Box(T) = …`). The groups are the checker's own tables, so a primitive or a constructor added to the language is reserved with it. The other domain types the standard library declares — `Url`, `Email`, `Uuid`, `FormData` — name types only a program builds values of (`File`, also in that table, is a primitive, and is reserved with the primitives). A program may declare its own under one of those names, and its uses then mean the program's type.
7. **No record field is named `_tag`.** At run time a variant is a record whose `_tag` field holds its name (`Some(1)` is `{_tag: "Some", _0: 1}`), and that field is how the runtime tells a variant from a record, so a record that had one would be read as a variant. A field so named, in a record type or a record literal, is [E0240](./errors.md#e0240-reserved-field-name). Any other name is the program's, `tag`, `_tags`, `_Tag`, `_0` and `__proto__` included: a field named `__proto__` is held, read, shown and compared as any other field is.

---

## 1.4 Store Layer (`slot`)

### 1.4.1 Syntax

```
slot-def    ::= 'slot' identifier ':' type-expr modifier? '=' init-expr
modifier    ::= 'transient' | 'volatile'
init-expr   ::= literal | record-literal | collection-literal | builtin-call
```

| modifier | Meaning |
|---|---|
| (none) | Retained on hot reload; subject to persistence |
| `transient` | Discarded on hot reload |
| `volatile` | Not written to the episode log, nor its text where an effect or an event carries it ([Runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)); discarded on hot reload |

At most one modifier: `volatile` already does everything `transient` does, so writing both says nothing `volatile` alone does not.

The initial value is required. A slot with no `=` would have to hold something before the program first writes to it, and the language has no value for that — no null, and no per-type zero.

Initial values are evaluated once, while the app object is built, before it is mounted — as `app.init` arguments are ([§1.12.1](#_1-12-1-when-init-arguments-are-evaluated)). One that panics ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)), such as `slot n : Int = [1, 2][5]`, leaves its slot with no value to start from, so the app does not start. The app object is still built. Mounting it reports the panic to `console.error` with its stack, located at the slot (`[kumiki] panic in slot "n": Index 5 is out of range for a List of length 2`), and shows the built-in panic display in the app's place ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)), and nothing else runs: no `app.init` entry, no `app.start`, no reducer, and no `app.error`, whose reducers would start from the missing value. No `error-boundary` sees it either, since no tile renders. The panic is raised outside any dispatch, so it is recorded as a `panic` step, under `category: "slot"`, only on an episode the host's episode logger has open as the mount runs ([Runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)). `kumiki smoke` reports it as a failure of the mount. `renderToString` rejects with the panic, and a `test` or a replay, which starts from the initial values, throws it; a throw that is not a panic, and so names no location, is the `cause` of a panic located at the slot there. A mount that hydrates a server-rendered page starts each slot the page's snapshot holds from the snapshot, not from its initial value ([Runtime §10.6.2](./runtime.md#_10-6-2-hydration)), so a panic in such a slot's initial value keeps nothing from starting and is not reported. A `volatile` slot does not start from the snapshot, which does not hold it, and a hydrate skips an entry for it that a server running a version that does not declare it `volatile` wrote: a panic in its initial value keeps the app from starting as above, and the panic display replaces the server-rendered page.

### 1.4.2 Invariants

1. **All slots are global**
2. Mutation is **only from a reducer's `do=`**
3. The initial value is **a pure expression only** (effects cannot be executed)
4. **Derived slots are prohibited** (use the `fn` layer for derived computation). This includes the runtime's `route` slot, read directly or through a `fn` call — it is installed by the mount, after every initial value has been evaluated ([E0304](./errors.md#e0304-derived-slot))
5. **A slot named `__proto__` is a slot like any other**: it is held, read, written, seeded and expected by a test, recorded and replayed as any other slot is, just as a record field of that name is a field like any other ([§1.3.6](#_1-3-6-invariants), inv. 7)

### 1.4.3 Examples

```kumiki fragment
slot todos       : Map(TodoId, Todo)              = {}
slot filter      : Filter                         = All
slot draft       : Text where len-lt(280)         = ""
slot session     : Option(SessionId)              = None
slot password    : Text                volatile   = ""
slot toast       : Option(Toast)       transient  = None
```

---

## 1.5 Side Effect Layer (`effect`)

### 1.5.1 Syntax

```
effect-def  ::= 'effect' identifier
                'cap' '=' capability-name
                'in'  '=' type-expr
                'out' '=' type-expr
                ('policy'      '=' policy-expr)?
                ('retry'       '=' retry-expr)?
                ('map-request' '=' map-expr)?

capability-name ::= identifier ('.' identifier)+
policy-expr     ::= 'latest' | 'latest-per-key' '(' expr ')' | 'queue'
                  | 'debounce' '(' duration ')' | 'throttle' '(' duration ')'
                  | 'once'
retry-expr      ::= 'none' | 'linear' '(' int ',' duration ')'
                  | 'exponential' '(' int ',' duration ',' float ')'
duration        ::= int 'ms' | int 's' | int 'm'   ; at most 2147483647ms
map-expr        ::= record-literal       ; conversion from high-level effect → low-level form
```

### 1.5.2 Semantics

- An effect is a **value** (a pure record)
- A reducer emits it with `emit name(args)`
- Execution is performed by the **runtime's effect dispatcher**
- A **capability check** is performed before execution (if undeclared, **compile-time error**)
- The result is delivered to a reducer as `effect-name.ok($value, $input)` or `effect-name.err($error, $input)`,
  where `$input` is the whole input the effect was emitted with ([§1.6.5](#_1-6-5-positional-binding))
- `policy=latest-per-key(<expr>)` and `map-request` are the effect's own
  expressions: both are applied to the effect's input, so `$1` is the only bind,
  a slot and a `fn` are readable, and `$route` is not a name here
- `$1` there has the type the effect's `in=` declares, as a tile's `$1` has the
  type of the tile's `in=`: on `in=UserQuery` with `type UserQuery = {id: Text}`,
  `$1.id` reads the field and `$1.idd` is
  [E0108](./errors.md#e0108-undef-member). An effect declared `in=Unit` is emitted
  with no argument, so `$1` is not bound there and reading it is
  [E0103](./errors.md#e0103-undef-ref-undef-slot)
- Both are checked like any other expression — an undefined name in the key is
  [E0103](./errors.md#e0103-undef-ref-undef-slot), not a runtime failure at dispatch
- A field a `map-request` record or map literal writes is held to the request
  of the effect's capability when that capability has a row in
  [http.md §6.6.1](./http.md#_6-6-1-request-fields): one the request does not have
  is [E0215](./errors.md#e0215-unknown-record-field), and one whose value is not of
  the type that section gives it is [E0201](./errors.md#e0201-type-mismatch): a
  `decode`, an http request's `headers` or an `indexed.read` query's `range`. So is
  a `Decoder.Text` / `Decoder.Bytes` written in an `indexed.read` by key. An effect
  with no `map-request` hands its input to the handler as the request, so those
  fields are held to the same types in its `in=` record:
  `in={key: Text, decode: Text}` on `storage.read` is E0201 at that `Text`
- A `latest-per-key` key is evaluated where the `emit` runs, so a slot it reads
  sees the reducer body's writes up to that statement and none after it
  ([http.md §6.4](./http.md#_6-4-cancellation))
- A `latest-per-key` key names the request it runs: an emit whose key is `==`
  ([§1.9.4](#_1-9-4-operator-types)) to an in-flight request's aborts that
  request, and one whose key is not leaves it running. The key is written the
  way a Map key is stored ([stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)), which
  tells values apart by `==` for every type but two — and, whatever its
  declared type, not for a non-finite number. A key of one of them, or of a
  type holding one in a field, a payload, an element or a `Map`'s value, is
  [E0233](./errors.md#e0233-policy-key-type) at the key:
  - a `Float`: `NaN` is one key and is not `==` to itself, and inside a
    record, tuple, `List`, `Map` value or variant `NaN`, `Infinity` and
    `-Infinity` are one key
  - a `File`: two Files with the same name, size and type are one key, while
    `==` holds only of a File and itself

- A `Decoder` has no `==` ([§1.9.4](#_1-9-4-operator-types)), and a key keeps
  none of the check a `Decoder.Json(T)` is, so a key that is or holds a
  `Decoder` is E0233 too
- Every other type is a key: a `Text`, `Int`, `Bool`, `Time`, `Bytes`,
  `EffectId` or `Unit`, a `nominal` or refinement over one, and a record,
  tuple, `List`, `Map`, `Option`, `Result` or union built from them —
  `latest-per-key({user: $1.user, page: $1.page})` runs one request per user
  and page. A `Map`'s own keys are stored the same way, so a `Map(Float, V)`
  is a key when its values are. A `Float` is keyed through `.show`, and a
  `File` through `{name: $1.name, size: $1.size}`
- A `duration` is at most `2147483647ms`, about 24.8 days, and a `timer`'s
  interval is held to it too: a browser cannot keep a longer wait and fires it
  at once, so a literal past it (`timer(3000000s)`) is a parse error where it is
  written. An `exponential` wait that grows past it is that long
- An effect may not take the name of a [standard effect](./stdlib.md#_2-6-standard-effects)
  (`navigate`, `navigate-replace`, `navigate-back`, `scroll-to`, `toast`,
  `confirm`, `log`): the runtime registers each of those under its own name at
  mount, so a declaration under one would never run
  ([E0234](./errors.md#e0234-reserved-effect-name))

### 1.5.3 Examples

```kumiki fragment
effect loadUser  cap=http.get
                 in=UserId
                 out=Result(User, HttpError)
                 policy=latest-per-key($1)
                 retry=exponential(3, 200ms, 2.0)
                 map-request={url: "/api/users/{id}", params: {"id": $1.show}, decode: Decoder.Json(User)}

effect persist   cap=storage.write
                 in=Map(TodoId, Todo)
                 out=Result(Unit, Text)
                 policy=debounce(300ms)
                 map-request={key: "todos", value: $1}
```

---

## 1.6 Reducer Layer (`reducer`)

### 1.6.1 Syntax

```
reducer-def ::= 'reducer' identifier
                'on' '=' event-pattern
                'do' '=' do-block

event-pattern ::= ui-event | effect-event | timer-event | lifecycle-event | route-event
ui-event      ::= 'ui' '.' ui-kind '(' selector ')'
ui-kind       ::= 'click' | 'submit' | 'change' | 'input' | 'focus' | 'blur' | 'key' | 'hover'
selector      ::= tile-ref
tile-ref      ::= identifier ('#' identifier)?    ; TileName or TileName#id
effect-event  ::= identifier '.' ('ok' | 'err') '(' bind (',' bind)* ')'
timer-event   ::= 'timer' '(' duration ')'   ; fires this reducer every intervalMs
lifecycle-event ::= 'app.start' | 'app.stop' | 'app.error'
                  | 'app.visible' | 'app.hidden' | 'app.online' | 'app.offline'
                  | 'app.http-401' | 'app.http-403' | 'app.http-5xx'
                  | 'tile.mount' '(' identifier ')'
                  | 'tile.unmount' '(' identifier ')'
route-event   ::= 'route.enter' '(' string ')'
                | 'route.leave' '(' string ')'
                | 'route.error' '(' string ')'
bind          ::= '$'? identifier | '_'       ; the identifier starts lowercase

do-block      ::= statement-list
statement-list ::= statement ((';' | newline) statement)*
statement     ::= assign | emit | let-stmt | if-stmt | match-stmt | for-stmt | block
assign        ::= lvalue ':=' expr
emit          ::= 'emit' identifier '(' (expr (',' expr)*)? ')'
let-stmt      ::= 'let' identifier '=' expr
if-stmt       ::= 'if' expr 'then' stmt-body ('else' stmt-body)?
match-stmt    ::= 'match' expr 'with' ('|' pattern '->' stmt-body)+
for-stmt      ::= 'for' identifier 'in' expr stmt-body
block         ::= '{' statement-list '}'
stmt-body     ::= block | statement-list   ; newline-based. Stops at `else` / `|` / `}`
lvalue        ::= path
path          ::= identifier
                | path '.' field-name        ; field path (Option/Result auto-unwrapped), §1.9
                | path '[' expr ']'          ; index/key path
```

**`ui.key`** runs its reducer for each key pressed in the tile, with the key as `$event.key` and `$event.code`. A key the user's input method takes is not one of them: those typed while a word is being composed, and the Enter that confirms it. So a field that sends on Enter sends nothing until the word is in the field, and the next Enter sends it whole. An Android keyboard takes no key: it presses Enter at once, and gives no name to the others, whose `$event.key` is `"Unidentified"` ([37-enter-sends-a-message](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/37-enter-sends-a-message.kumiki)).

**Forms of `stmt-body`**:
- Single statement: `if cond then x := 1 else x := 2`
- Multiple statements (block): `if cond then { x := 1; y := 2 } else x := 3`
- Multiple statements (newline): continues with newline/`;` separators until reaching `else` / `|` / `}` / EOF

A block is a statement too, so it may stand wherever one may: as the whole of a `do=` (`do= { x := 1; y := 2 }`), after another statement, or in another block. Its statements run in order with those around it, and count with them where a slot may be written once ([§1.6.4](#_1-6-4-invariants) inv. 4).

In other words, you can mix one-line layout and block layout. When writing in newline-based style, you only need to insert newlines so that the following statements stop at the right position before the next keyword (such as `else`).

**Multiple subscriptions to the same event are allowed.** When two or more reducers
declare the same `on=` pattern (e.g. both subscribe to `ui.click(SubmitBtn)`), all
of them fire in definition order — see [§1.6.4](#_1-6-4-invariants) Invariant 3.

**`ui.focus`, `ui.blur` and `ui.change` are the user's.** A browser fires `blur` and `change` on a focused control that is taken off the page, and `focus` on one that gets it back. A render that takes the control away, hides it, moves it or draws it again runs no reducer on either: the user has not left it. So in a field a `ui.key` reducer hides on Escape, a `ui.blur` reducer that saves what was typed does not run. What the user typed in a field that is moved, hidden or drawn again stays in it, unless the render has another text for it, and the field's `ui.change` runs once, when they leave it or press Enter in it. A render that disables the field puts the user out of it, so its `ui.change` and its `ui.blur` run once the page is drawn. A control that takes the focus by `auto-focus` ([Forms §5.3.3](./forms.md#_5-3-3-auto-focus)) runs its `ui.focus`.

### 1.6.2 Selectors

A selector is **`TileName`** or **`TileName#id`** only (CSS attribute selectors have been removed).

```kumiki snippet
reducer add     on=ui.click(AddBtn)         do= ...
reducer toggle  on=ui.click(TodoRow)        do= ...
reducer login   on=ui.submit(form#login)    do= ... # ❌ 'form' is a built-in element, not a tile name
```

To bind events directly to built-in elements (`button`, `input`, `form`, etc.), **create a wrapper tile**:

```kumiki snippet
tile LoginForm = form(...) {id: "main"}

reducer doLogin
    on=ui.submit(LoginForm)         # reference by tile name
    do= emit login({...})
```

**`TileName#id`** narrows a subscription to dispatched elements whose `{id}` prop equals `id`. A bare `TileName` reducer still fires for every instance; an `#id`-scoped reducer fires **only** when the runtime sees a matching id. Use it to make intent explicit when several tiles wrap the same built-in element, so the wrong one cannot quietly trigger the wrong reducer:

```kumiki snippet
tile NewForm  = form(submit-text="add",  text=draft.new)  {id: "new"}
tile EditForm = form(submit-text="save", text=draft.edit) {id: "edit"}

reducer add  on=ui.submit(NewForm#new)   do= ...   # only the "new" form
reducer save on=ui.submit(EditForm#edit) do= ...   # only the "edit" form
```

The `{id}` prop is also rendered as the element's native HTML `id` attribute. Multi-reducer rules from [§1.6.4](#_1-6-4-invariants) Invariant 3 apply unchanged: a bare-`TileName` reducer and an `#id`-scoped reducer that both match the same event still run in definition order.

**A selector on a container reaches the descendants that hand the event to a reducer.** Most container kinds hand nothing to a reducer themselves — a `box` has no `keydown`, no `focus` and no `submit` of its own, and its renderer never calls `onClick` for the `click` it fires — so `ui.<ev>(<Container>)` is wired onto every descendant whose kind is in the allowed set for `<ev>` ([§W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) lists them). `ui.hover` is the unrestricted case: it is wired onto the container *and* onto each descendant, because `mouseenter` does not bubble.

**`#id` on a container names the descendant that dispatches.** The id is compared with the element that dispatched, so it is a descendant's id — written either way, `id="save"` or `{id: "save"}` — and the container's own id only for an event wired onto the container itself. With `tile Toolbar = row(button(text="Save", id="save")) {id: "toolbar"}`, `ui.click(Toolbar#save)` fires for the Save button, and `ui.click(Toolbar#toolbar)` never fires: a click on the row fires `click` there, but the row's renderer never calls `onClick`, so nothing dispatches it; under `--strict-selector-id` that selector is [E0212](./errors.md#e0212-selector-id-mismatch-opt-in-via-strict-selector-id).

**How the descendant is written makes no difference.** A body that names a child tile is walked exactly as an inline one, to any depth, so these two are one program:

```kumiki snippet
tile Leaf   = input(placeholder="type")
tile RefBox = box(Leaf)                          # a tile reference
tile Inline = box(input(placeholder="type"))     # the same tree, spelled out

reducer typed on=ui.key(RefBox) do= ...          # wired onto the input, both ways
```

The tiles a subscription reaches are decided by the path a descendant is rendered under, not by the descendant alone: a `Leaf` rendered *beside* `RefBox` is not inside it and receives no handler from it. When several enclosing tiles subscribe to one event on one descendant, [§1.6.4](#_1-6-4-invariants) Invariant 3 applies as usual — every match fires, in definition order.

A handler written for that same event on a *call site* of the descendant tile (`Btn {onClick: r}`) **joins** the lifted subscriptions rather than replacing them: `r` and every enclosing tile's reducer all fire, in definition order ([§1.7.3](#_1-7-3-event-handler-props)). So a subscription on a container reaches *every* descendant that hands the event to a reducer, a button with its own handler included: `ui.click(TodoRow)` on a row holding a checkbox and a delete button runs on both. Subscribe to the narrowest tile the event means — `ui.click(TodoCheck)` with `tile TodoCheck = check(...)` — rather than to the row around it.

### 1.6.3 lvalue Semantics

An lvalue is a **path**, and you can directly mutate nested fields or the contents of an Option. The compiler expands this into an immutable update.

The steps a path may take are a **closed set**: a field (`.name`), an index (`[key]`), and `.get` on an `Option` / `Result`, or on a union whose every variant is one of their tags, which reads as one ([E0108](./errors.md#e0108-undef-member)). Nothing else is an lvalue — in particular a stdlib member is not one, and `name.length := 9` is [E0602](./errors.md#e0602-unassignable-member) rather than a write. There is nothing for such a write to mean: a member derives a value from the receiver, so there is no place in the receiver for the assignment to land. A union has no fields either, since a variant carries its payloads by position. So a field step into a union names nothing: with `type U = A(Int) | Z`, `u.a := v` is [E0108](./errors.md#e0108-undef-member), as the read `u.a` is, a step through one of its members is E0602 there as on any receiver (`u.show := 1`), and a name that is no member of it, such as `u.length`, is E0108 as well. That holds for a name a variant's payload declares as a field too: the step reads the variant, never its payload, so `p.x` on `type P = A({x: Int}) | Z` is E0108, read or written. A payload is read with a `match`, and the union is written whole (`u := A(n)`).

```kumiki snippet
# These reducer statements:
todos[id].done := true
editor.title := "New"
editor.get.body := "Body"        # via Option (compiler expands to Option.map)

# are internally expanded as:
todos := todos.update(id, $1.copy(done=true))
editor := editor.copy(title="New")
editor := editor.map($1.copy(body="Body"))
```

**Going via `.get` is safe**: assigning when the Option is `None` is a no-op (does not panic). If you want to explicitly panic, write `editor := Some(editor.get.copy(body="Body"))`. `.get` is the same polymorphic unwrap it is when read ([Standard Library §2.2.4](./stdlib.md#_2-2-4-option-t)), so a `Result` behaves alike: the write edits an `Ok` payload and skips an `Err`. Note that only the *assignment* is safe — a right-hand side that reads `editor.get` while the Option is `None` still panics.

**An index step names a place in its receiver**, and what it names depends on the receiver:

- **`Map(K, V)`** — the entry at the key, and the index is a `K`, in a read as in a write (anything else is [E0201](./errors.md#e0201-type-mismatch)). A key is accepted the way a value of `K` is ([§1.3.5](#_1-3-5-type-canonicalization)): with `TodoId` and `PostId` both declared `nominal Text`, a `PostId` is no key of a `Map(TodoId, V)`, while a `TodoId`, a `Text` and the literal `"t1"` are. `m[k] := v` inserts or replaces the entry; `m[k].f := v` writes a field of the entry, and on an absent `k` writes nothing, as the `update` it expands to does. A read `m[k]` at an absent `k` is a **panic** ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)), as a List index past the end is: there is no `V` for it to answer. `m.get(k)` is the read that answers `None` there instead. In a tile the read runs during render, so an absent key panics that render, the first one included: the nearest `error-boundary` shows its fallback, and with none the built-in panic display replaces the page ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)). A tile reads a key that may be absent through `m.get(k)` or `m.get-or(k, d)`.
- **`List(T)`** — the element at the position, and the index is an `Int` (anything else is [E0201](./errors.md#e0201-type-mismatch)). `xs[i] := v` replaces the element at `i` in a new `List` of the same length, and `xs[i].f := v` writes through it; every level keeps its shape. An index that names no element — `i` past the end, or negative — is a **panic** ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)): the reducer's writes roll back and `app.error` runs. A read `xs[i]` panics at the same indices, so the two sides of `:=` agree; `xs.get(i)` is the read that answers `None` there instead. To grow a list, write `xs := xs.push(v)`.
- **`Set(T)`** — nothing. A Set has membership and no places, so `s[x] := v` is [E0602](./errors.md#e0602-unassignable-member) and the read `s[x]` is [E0232](./errors.md#e0232-index-into-set); membership is read with `.has` and changes through `.add` / `.remove` / `.toggle` ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)).
- **Any other type** — nothing. A record, a scalar (`Int`, `Text`, …), an `Option`, a `Result`, a `Tuple` and a union have no place an index names, so an index step into one is [E0602](./errors.md#e0602-unassignable-member) as well, reported at the step: `r["a"] := v` on a record, `n[0] := v` on an `Int`, and `xs[0][0] := v` on a `List(Int)`, whose element is an `Int`. A record's field is written with a field step (`r.a := v`), the payload of an `Option` / `Result` through `.get`, and anything else is replaced whole (`n := v`). Read through a `Text` literal key, a record or a `File` is the field the key names, judged as the field step is: `cfg["label"]` has the type `cfg.label` has, `file["name"]` is a `Text`, and `cfg["nope"]` is [E0108](./errors.md#e0108-undef-member) at the key, as `cfg.nope` is. A key reads a field and never a member, so `cfg["show"]` is E0108 too. Any other key into a record names no one field: a computed `Text` key reads a value of no type, and a key that is no `Text` — `cfg[0]`, `cfg[true]`, `cfg[n]` on an `Int` `n` — is [E0238](./errors.md#e0238-unindexable-read); a key whose type cannot be decided is not reported. None of the others has a value for a read to answer either: `n[0]` on an `Int`, `t[0]` on a `Text`, `o[0]` on an `Option` and `file[k]` by a computed key are [E0238](./errors.md#e0238-unindexable-read).

The name is dispatched, not reserved: on a record that declares a field named `get`, `rec.get.title := v` writes that field. Both sides resolve `.get` by the same rule — a record's own field wins, otherwise it is the unwrap.

A program's own union that reads as an `Option` or a `Result` ([Standard Library §2.2.3's dispatch rule](./stdlib.md#_2-2-3-list-t)) is written through `.get` as that type: the write is held to the `Some` / `Ok` payload's type, and each step after `.get` to that payload's own. With `type Job = Ok({done: Int, note: Text}) | Err(Text)`, `job.get.note := 5` is [E0201](./errors.md#e0201-type-mismatch) `Expected Text but got Int`, and `job.get := {done: "no", note: "x"}` is E0201 at `"no"`. A payload that declares a field named `get` is written as that field, by the rule above. A union that reads as neither has no `.get` to write through ([E0108](./errors.md#e0108-undef-member)).

A `bind=` target reaching through `.get` is a **read** as well as a write, so it panics while the value is empty: `input(bind=draft.get.title)` with `draft = None` fails during the first render and the app does not mount. Reach such a control through a `match` on the Option, or behind `when(draft.is-some, …)`, the way any other `.get` read in a tile is reached ([W0238](./errors.md#w0238-unguarded-get-warning)), and keep binding the slot's path inside the arm: `| Some(_) -> input(bind=draft.get.title)`. The name an arm binds is a value, not a place, so `| Some(d) -> input(bind=d.title)` is [E0229](./errors.md#e0229-bind-target-not-slot). A step through an index is a read in the same way: `input(bind=rows[i].title)` panics the render while `i` names no element of `rows`, as the read `rows[i].title` does ([Forms §5.1](./forms.md#_5-1-two-way-binding-of-individual-inputs)).

**`.copy(field=value, ...)`**: a shortcut for an immutable update of a record. It looks like a method call, but internally the named args are collected and expanded into `recordCopy(rec, {field: value, ...})`. It takes nothing but fields, so `p.copy(q)` and `p.copy()` are [E0213](./errors.md#e0213-call-arity-mismatch). You can update multiple fields at once:

```kumiki snippet
editor := editor.copy(title="New", body="Body", updatedAt=now)
issue.copy(status=Done, priority=High)
```

### 1.6.4 Invariants

1. **Pure function**: input = (slot set, event payload), output = (new slot values, emit set)
2. **Direct execution of effects is not allowed**. Only emission via `emit`
3. **Multiple reducers matching the same event run in definition order**
4. **Writing to the same lvalue path is allowed at most once within a single reducer** (path-shape granularity, E0601)
   - Duplicate detection is done by the **shape** of the path. `issues[k].status` and `issues[k].updatedAt` are different paths → can coexist
   - Writing the same shape twice is a violation: `x := 1; x := 2` ✗
   - In the **mutually exclusive branches** of `if/match`, each branch is counted independently. Writing the same shape in both the then and else is OK (at runtime only one of them runs)
   - Examples:
     - `issues[iid].status := s; issues[iid].updatedAt := now` ✓ (different field paths)
     - `if cond then x := 1 else x := 2` ✓ (mutually exclusive branches)
     - `x := 1; x := 2` ✗ (same path, sequential)
     - `if cond then x := 1 else x := 2; x := 3` ✗ (same path again after combining mutually exclusive branches)
   - Even with the same shape, different index values (`m[k1]` and `m[k2]`) cannot be statically decided, so they are treated as 1 write (the stricter side). If you want to update multiple keys, use a `for` loop
5. **Calling `fn` is allowed** (safe because it is pure)
6. **The batch commits all-or-nothing**: if any slot's new value violates its type's refinement, other than where it is what the slot's declared default is, the entire reducer application is discarded — no slot write, no `emit`, no `stop-timer` — and the rejection is reported (see [batching](./runtime.md#a-batch-commits-all-or-nothing)). A reachable bound is the program's business: write the guard.
   - `volume := volume + 1` on `Volume = nominal Int where between(0, 11)` ✗ at 11 (rejected and reported)
   - `if volume < 11 then volume := volume + 1` ✓
7. **A slot read reads the value the body most recently wrote to that slot**, wherever the read sits: in a `match` arm, in a statement-level `if` / `match`, in the body of a `let … in`, in a method's predicate or element lambda (`names.filter($1 == noteKey)`), or directly in the body. After `noteKey := "b"`, every read of `noteKey` that runs later in that application is `"b"`. A read that runs before any write to that slot in this application reads the value the slot held when the reducer started.

### 1.6.5 Positional Binding

| Syntax | Meaning |
|---|---|
| `$1`, `$2`, ... | the bind order of an `effect-event`; within a `fn`, the argument order; **within a tile, the tile's `in=` argument** (`$1` only — a tile takes a single positional argument); within an effect's `map-request` and `latest-per-key` key, the effect's `in=` input (`$1` only, [§1.5.2](#_1-5-2-semantics)) |
| `$el` | the `{...}` props of the tile a `ui.*` event fired on, and what the event adds to them ([Standard Library §2.3.12](./stdlib.md#_2-3-12-what-an-event-carries)) |
| `$event` | the payload of an `app.error` or a `route.error`; on a `ui.*` event, the same record as `$el` |
| `$route` | the Route at route.enter / route.leave / route.error, and in a link's prefetch target — nowhere else ([Routing §3.4](./routing.md#_3-4-route-lifecycle)). Any other reducer reads the `route` slot |

A reducer's trigger decides which of the last three it binds:

| Trigger | `$el` | `$event` | `$route` |
|---|---|---|---|
| `ui.<event>(<Tile>)` | yes | yes | — |
| `<effect>.ok` / `<effect>.err` | — | — | — |
| `timer(<duration>)` | — | — | — |
| `app.error` | — | yes | — |
| any other `app.*`, `tile.mount`, `tile.unmount` | — | — | — |
| `route.enter`, `route.leave` | — | — | yes |
| `route.error` | — | yes | yes |

Reading `$el` or `$event` where the trigger binds none is **E0245**, and `$route` is **E0119**. What an effect hands over is named in the trigger instead, `on=load.ok($value, $input)`. A reducer something else calls as well is held to that caller too: a tile's handler prop hands over `$el` and `$event` and no `$route`, a [`confirm`](./stdlib.md#_2-6-standard-effects)'s `onYes` / `onNo` hands over none of them, and a link's [prefetch](./routing.md#_3-8-prefetch) hands over `$route` alone.

No other `$` name is bound. The current time is `now` ([stdlib.md §2.4.2](./stdlib.md#_2-4-2-time)), so `$now` is an undefined reference (**E0103**).

> **An `effect-event` trigger cannot bind these names.** The compiler reserves `$el`, `$event` and `$route` in every reducer body, and seeds each one the body names from whatever the trigger's payload carries — so a bind that takes one of them is a second declaration of the same name, and `on=load.ok($el, _)` is **E0121**. The numbered binds stay bindable; nothing else declares one.

> **A bind list's names must be distinct.** A bind list names the payload's positionals in order, so two binds naming one thing leaves the other positional with no name to read it by — `on=load.ok(dup, dup)` is **E0123**. `_` is exempt however often it is written, and occupies a position rather than skipping one: it is the spelling for a positional the reducer does not read.

> **A bind starts with a lowercase letter.** A bind names whatever its position holds and tests nothing, so a variant written there, `on=load.ok(None, _)`, would run on every `ok`: it is **E0130**. Bind the payload and `match` it in the body.

> **The first bind has the type the effect's `out=` declares.** On `out=Result(T, E)`, `load.ok($v, _)` binds `$v : T`; any other `out=` is the whole value on `.ok`. So `session := $v` into a slot of another type is **E0201**, and a member call on `$v` answers from `T` as it would on a slot of that type. A `T` the capability's built-in handler does not deliver, such as a `Text` where the request's `decode` is `Decoder.Bytes`, is **E0310**. On `.err`, an effect on a storage / session / indexed capability binds `$e : Text`: those effects deliver the failure's message, also when the `map-request` or a host provider throws ([Storage Effects](./http.md#_6-7-storage-effects)), so `problem := $e` stores it and `$e.message` is **E0108**. Their `out=` must say so — `Result(T, Text)`; any other `E` is **E0306**. `.err` on any other capability is not typed from `out=`: an HTTP handler delivers its `{status, message, body}` record, which an HTTP request effect's `out=` declares as `Result(T, E)` with an `E` assignable to `HttpError` (**E0307** otherwise), and a custom capability's value is its provider's ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)), so reads of `$e` there are not checked. A standard effect answers `Unit` and fails with `{message: Text}`, and its binds have those types ([Standard Library §2.6](./stdlib.md#_2-6-standard-effects)).

> **The second bind is the input the effect was emitted with, and has the type its `in=` declares.** A standard effect's is the `in=` [Standard Library §2.6](./stdlib.md#_2-6-standard-effects) gives it. It is the whole input, not the key a `latest-per-key` policy reads off it. With `effect updateNote … in=Note … policy=latest-per-key($1.id)`, `updateNote.ok(_, $note)` binds `$note : Note`, and the note's id is `$note.id`: `notes.has($note)` on a `Map(NoteId, Note)` is **E0201**, and `$note.idd` is **E0108**. Only an effect whose input is the id itself, `in=NoteId`, binds the id. An emit that passes nothing, of an effect with `in=Unit`, has the input `()`.

> **`$route` is a `Route`, and a panic's `$event` is typed.** In a `route.enter` / `route.leave` / `route.error` reducer, `$route` has the standard `Route` type, as the `route` slot does everywhere ([Routing §3.2](./routing.md#_3-2-current-route-state)). A [prefetch](./routing.md#_3-8-prefetch) target on any other trigger reads it with no declared type, because on its own trigger it is empty. An `app.error` reducer's `$event` is the standard `PanicInfo`, and a `route.error(<pattern>)` reducer's is a `RouteErrorInfo`, the same fields with the `pattern` the reducer names on top ([Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)). So `n := $route.path` into an `Int` slot is **E0201**, and `$event.mesage` is **E0108**.

> **A `ui.*` trigger's `$el` and `$event` are typed by the tile.** Both name one record: the data props of the element the event fired on, and the fields the event adds, which [Standard Library §2.3.12](./stdlib.md#_2-3-12-what-an-event-carries) lists for each kind of tile and event. So on `ui.input(Field)` over a text `input`, `n := $event.value` into an `Int` slot is **E0201** and `$event.vaule` is **E0108**. A reducer no element hands anything to, such as one on `ui.click(_)` that no handler prop names, reads both with no declared type.

> **In a `fn`, a positional is a parameter.** `$1` is the first parameter and `$2` the second — the same value, with the type the parameter declares — so `fn plus(a: Int, b: Int) -> Int = $1 + $2` is `a + b`. There is one positional per parameter: `$1` in a `fn` with none, or `$2` in a one-parameter `fn`, is an undefined reference (**E0103**). A fragment inside the body binds its own `$1` / `$2`, which shadow the `fn`'s: in `fn dbl(xs: List(Int)) -> List(Int) = $1.map($1 * 2)` the receiver is `xs` and the fragment's `$1` is each element.

> **`$1` in a tile requires `in=`.** A tile may reference `$1` (e.g. `todos[$1]`) only if it declares an `in=` argument type — `tile TodoRow in=TodoId = … todos[$1] …`. Using `$1` in a tile with no `in=` is an undefined reference (**E0103**): there is no positional argument to bind. See [Examples](#_1-7-4-examples).

### 1.6.6 Examples

```kumiki fragment
reducer addTodo
    on=ui.submit(NewTodoForm)
    do= let id = TodoId.fresh()
        todos[id] := {id, text=draft, done=false, createdAt=now}
        draft := ""
        emit persist(todos)

reducer toggle
    on=ui.click(TodoCheck)
    do= todos[$el.todoId].done := not todos[$el.todoId].done
        emit persist(todos)

reducer loaded
    on=loadUser.ok($user, $id)
    do= users[$id] := Loaded($user)

reducer editTitle
    on=ui.input(TitleInput)
    do= editor.get.title := $event.value
```

### 1.6.7 Scoping and Shadowing

A name declared over one already in scope **shadows** it: every read below the declaration is the inner binding, and the outer one is back once the scope that declared the inner one ends. Every declaring form binds this way — a `let` statement, a `for` bind, a match-arm pattern, and the `let … in` expression ([§1.9](#_1-9-expression-language)). A shadowing bind takes its type from its own value only: when that type cannot be decided, a read of it is undecidable, never the type of the slot or binding it shadows.

The scopes are the reducer body and every nested statement body inside it: a `for` body, each branch of an `if`, each match arm including a catch-all `_`, and a block written as a statement. A binding declared in one of those ends with it.

An expression that binds a name is a scope of its own, wherever it is written: the body of a `let … in`, each arm of a `match` expression — a value's or a tile's — and the body of a tile's `for`. The binding ends with the expression, so a read after it — in a later statement or operand, or in a sibling argument of a tile — is [E0103](./errors.md#e0103-undef-ref-undef-slot). Move the read into the expression. The value a `let … in` binds can instead be bound where both reads see it: with a `let` statement in a reducer; with one `let … in` around both reads in a `fn` or a slot initializer; in a tile, by moving both reads into a tile that declares `in=` and passing it the value. The entries of `app.init` share no expression, so there the read can only move into the `let … in`.

A declaration's own right-hand side is evaluated **before** the name it declares is in scope, so `let n = n + 1` reads the binding it shadows rather than the one being declared.

Binds written **side by side** are peers rather than a shadowing pair, because nothing nests them: two binds of one pattern (`Both(a, a)`) are [E0122](./errors.md#e0122-duplicate-pattern-bind), and an `effect-event` bind list is the same shape ([E0123](./errors.md#e0123-duplicate-effect-bind)). A name repeated there is not a shadow — it is a value the pattern or the trigger has left with no name to read it by.

A `let` may take one of the [positional bindings](#_1-6-5-positional-binding). Those are declarations like any other, so the `let` wins for every read below it — including a `$route` in a reducer whose trigger binds none, which is that `let`'s value and not a payload read ([E0119](./errors.md#e0119-route-bind-out-of-scope)). An `effect-event` bind is the one position that cannot take one of the names ([E0121](./errors.md#e0121-reserved-bind-name)): a bind list names the payload's positionals, so a bind that took `$el` would have nowhere left to put the positional it stands for.

```kumiki fragment
reducer shadowing
    on=ui.click(Btn)
    do= let $el   = "chosen"                # wins over the positional binding
        let label = "first"
        let label = label + "+second"       # the right-hand side reads the `let` above
        for label in tags { hits := hits + 1 }   # binds inside the loop only
        note := label + "/" + $el           # "first+second/chosen"
```

---

## 1.7 View Layer (`tile`)

### 1.7.1 Syntax

```
tile-def     ::= 'tile' identifier
                 ('in' '=' type-expr)?
                 ('sub-routes' '=' route-map)?
                 ('error-boundary' '=' identifier)?
                 ('scroll-restoration' '=' bool)?
                 '=' tile-expr

tile-expr    ::= tile-call
               | match-expr
               | control-flow
               | '()'                        ; renders nothing

tile-call    ::= identifier '(' (tile-arg (',' tile-arg)*)? ')' ('{' prop (',' prop)* '}')?
tile-arg     ::= (identifier '=')? expr
prop         ::= identifier ':' expr

control-flow ::= when-expr | for-expr | if-expr
when-expr    ::= 'when' '(' expr ',' tile-expr ')'
for-expr     ::= 'for' identifier 'in' expr tile-expr
if-expr      ::= 'if' expr 'then' tile-expr 'else' tile-expr

match-expr   ::= 'match' expr 'with' match-arm+
match-arm    ::= '|' pattern '->' tile-expr
pattern      ::= identifier
               | identifier '(' bind (',' bind)* ')'
               | '_'
```

**`( … )` vs `{ … }` — arguments/children vs props**:
- `( … )` is the **argument & children list**: positional child tiles (`column(A, B)`), value arguments (`heading("Hi")`), and named arguments (`button(text="Save", onClick=r)`, `input(bind=draft)`). A child tile or another tile call goes **here**.
- `{ … }` is the **props block**: `key: value` pairs only — style/layout/ARIA props and event-handler bindings (`{pad: "lg", gap: "md"}`, `{todoId: $1}`, `{onClick: r}`). It contains **no tile calls and no children**. Writing a tile call inside `{ … }` (e.g. `link(to="/x") {text("Home")}`) is a parse error.
- A named argument and a `{ … }` entry of the same name are **one prop**, however it is written: `modal(text("x"), open=false)` and `modal(text("x")) {open: false}` render alike. That holds on every builtin and for every prop it reads — the ones a kind takes for itself (a `modal`'s `open`, a `select`'s `options` and `bind`, a `list`'s `ordered`, a `button`'s `text` and `type`, a `link`'s `prefetch`, …) as much as the common props of [Standard Library §2.3.10](./stdlib.md#_2-3-10-common-specification-of-props) — and `kumiki check` reads the prop the way it renders. When a call writes both, the block's value is the one read. A builtin's content is not a prop: a positional one is read from `( … )` only, and the named argument a value builtin otherwise takes it as is read as a prop is, as the next item says. A `button`'s label is read the same way: on the `button` call itself, its `text` is one prop in either spelling, so `button() {text: "Save"}` shows `Save` as `button(text="Save")` does. A user tile's call site still does not relabel the button the tile renders: with `tile Ghost = button(text="Ghost")`, `Ghost {text: "Other"}` and `Ghost(text="Other")` both show `Ghost` ([§1.7.3](#_1-7-3-event-handler-props)). In a tile-test's `expect` tree the block is not compared, so `kumiki check` reads that tree's props from its named arguments alone ([Testing §8.4](./testing.md#_8-4-tile-snapshot-tests)). A value builtin's named content is the exception, since it is content and not a prop: `label() {text: "A"}` there asserts `text: "A"`, and a block `text` the builtin never reads is E0129 there as `text=` is.
- A tile's **label/content** is passed in `( … )`: it is the first **positional** value-arg for the text builtins (`text("Home")`, `heading("Hi")`, `code("…")`) — a named argument is a prop wherever it is written, so `heading(level=2, title)` says `title` and `level` stays a prop — and a **named** arg for `button` (`button(text="Save")`). (`button` also accepts `{text: "Save"}` in its props block; both compile to the same node.) `link` and `label` take either: their first positional argument (`link("Home", to="/x")`, `label("Name")`), or `text=` when none is written (`link(to="/x", text="Home")`) — so, as for `editable`, `text=` beside a positional argument is never read. That `text=`, like `image`'s `src=` and `icon`'s `name=`, is one argument with the `{ … }` entry of its name: `label() {text: "Name"}`, `link(to="/x") {text: "Home"}`, `image(alt="Logo") {src: "logo.png"}` and `icon() {name: "plus"}` render as `text=`, `src=` and `name=` do, and when a call writes both, the block's value is the content. An argument written as content that the builtin never reads — a second positional argument, `text=` on a text builtin with no positional one, `text=` beside a positional one on `link` / `label` / `editable`, or any content on an `editable` that has a `bind=`, which shows the slot — is [E0129](./errors.md#e0129-unrendered-arg), whether a `text` among them is written as `text=` or in the block: `text=` is the label argument of `button` / `link` / `label` / `editable`, and a prop on the text builtins.
- The builtins that render their positional arguments as children are the containers: `page`, `region`, `row`, `column`, `stack`, `overlay`, `grid`, `box`, `card`, `panel`, `scroll`, `form`, `fieldset`, `list`, `list-item`, `table`, `table-head`, `table-body`, `table-row`, `table-cell`, `modal`, `drawer`, `tooltip`, `popover` and `details`. Every other builtin that is not a value builtin (`text`, `heading`, `markdown`, `code`, `editable`, `label`, `link`, `image`, `icon`) renders no positional argument, tile or value — `button`, `input`, `progress`, `divider`, … — so one written there is [E0129](./errors.md#e0129-unrendered-arg), which names what the builtin shows instead (`button(text="Go")`, `progress(value=…)`); a tile goes beside it, in a container. A container's positional argument renders only when it is a tile — a `tile-expr`, or the name of a defined tile, written alone or called (`leaf`, `leaf()`). The name of a tile the program defines is that tile there, whatever its case and whatever else has the name: a slot or a `fn` of the same name, which [E0007](./errors.md#e0007-duplicate-definition) allows since it counts definitions per layer, or a `let` / `for` / `match` binding in scope. So `column(leaf)` beside a `slot leaf` renders the tile, as `column(Leaf)` renders `Leaf`. It is the one place a binding does not shadow a definition ([§1.6.7](#_1-6-7-scoping-and-shadowing)): a value there renders nothing and is E0128 whatever it is, so the tile is the only reading of the name that can hold. The name is the tile called with nothing passed, so a tile that declares `in=` is [E0213](./errors.md#e0213-call-arity-mismatch) there, and its body reads its own scope, as a call's does, not the bindings around the child. Where a value belongs (`text(leaf)`, `Card(leaf)`, a named argument) the name is the value. A value there — `column(text("a"), 42)`, a slot, `column(let x = 42 in Card(x))` — renders nothing and is [E0128](./errors.md#e0128-value-as-child): show it with a tile (`text(n.show)`) or write it where it is used. A `fn` that computes it is called in those same places, since the call is a value too: `column(greeting())` is E0128, where `column(text(greeting()))` and `column(Card(f()))` render. Where a value belongs (a value builtin's content, a user tile's input, a named argument) a `let` is a value, and is checked like one. A tile body and a `when` / `if` / `for` / `match` arm are a `tile-expr` themselves, so a `let` there is a parse error, and a name there is read as a tile call: a value named there — `when(c, total)`, `if c then greeting() else Header`, `for x in xs x` — is E0128 as well. The name of a builtin tile is a value in a container, so `column(divider)` renders nothing and is E0128 (write `divider()`), while in an arm or a body it is read as the call (`when(c, divider)`). A value in scope of the same name is that value in both places ([§1.6.7](#_1-6-7-scoping-and-shadowing)): `for spinner in xs when(c, spinner)` is E0128 too, and `spinner()` is the builtin.

**Semantics of `when(cond, tile)`**:
- `cond` is true → render `tile`
- `cond` is false → **omit that child from the tree** (no effect on siblings)
- If the parent tile is `column(A, when(c, B), C)`, then with `c=false`, `[A, C]` is rendered
- Because the runtime skips null/undefined children, `when` is a safe way to produce a "blank"

**Value context vs tile context for `if` and `match`**:
- A tile argument is a tile only as a **positional argument of a builtin that does not read it as content** — every builtin but `text`, `heading`, `markdown`, `code`, `editable`, `label` and `link`. Only a container (`column`, `row`, `card`, `box`, …) renders it; on the others (`button`, `progress`, `image`, …) it is [E0129](./errors.md#e0129-unrendered-arg), tile or value, but it is read as a tile so that any tile parses there. There, `if` and `match` are tile expressions (`TileIf` / `TileMatch`) whose arms return tiles, a builtin's name followed by `(` or `{` is a call to that builtin, and a capitalised name is a user tile — or, where no tile has it, the variant constructor of that name, as the item on constructors below says. Any other lower-cased name followed by `(` parses as an expression there, and in a container it is still the call of the tile the program defines under that name, as the name written alone is, whatever value or `fn` has it too: `column(leaf())` renders `leaf` as `column(Leaf())` renders `Leaf`, `column(needs(n))` passes `n` as the tile's input, and a `fn` of the same name is called only where a value belongs (`text(leaf())`). Only that call form is: a props block or a named argument on it (`leaf() {pad: "lg"}`, `leaf(onClick=r)`) is a parse error, so a tile given those is defined under a capitalised name. A builtin tile's name called there is that builtin's call even where the program defines a tile of the name: with `tile divider` defined, `column(divider)` renders the program's tile and `column(divider())` the builtin. A lower-cased call that names no tile is a value, and in a container is [E0128](./errors.md#e0128-value-as-child).
- Every other tile argument is a value: the content a value builtin reads from a positional argument, a user tile's input, and **every named argument**, whatever it is called. There, `if` and `match` are value expressions (`IfExpr` / `MatchExpr`) whose arms return values (Text, Int, a variant, …), a call is a call (`Say(label("x"))` passes what the `fn` `label` returns, and a builtin tile's name called where no `fn` has that name is [E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier), or [E0236](./errors.md#e0236-tile-as-content) as a value builtin's content), and an expression that starts with a capitalised name is an expression (`selected=All == filter`). The one other shape is [§1.7.3](#_1-7-3-event-handler-props)'s: a capitalised name written as an event handler of a builtin that does not read its positional argument as content is a tile call, and on any tile a handler written in the brace form carrying arguments or props (`Bump {x: 1}`, `Bump(1) {}`) is one too, which is [E0201](./errors.md#e0201-type-mismatch).
- `when` and `for` have no value form, so they are tiles wherever they are written. Where a value belongs nothing renders one: as a value builtin's content it is [E0236](./errors.md#e0236-tile-as-content), and as a user tile's input or another named argument [E0201](./errors.md#e0201-type-mismatch) (`progress(max=when(c, …))`, `box(header=when(c, …))`), save the exceptions listed there.
- A capitalised name that no tile has but a variant constructor does — `None`, `Some`, `Ok`, `Err`, or a tag of any other union: the standard library's (`HttpBody`'s `Empty`, `Text`, …), a program `type`'s, or one written inline (`slot mode : Light | Dark`) — is that constructor in a tile position too, a value, bare or applied. So `column(text("a"), None)`, `when(c, Some(1))` and `column(Empty)` render nothing and are [E0128](./errors.md#e0128-value-as-child), as `column(42)` is; show the value with a tile (`text(…)`). In a tile position, a tile the program defines under a tag's name is that tile, and a capitalised name that is neither a tile nor a constructor is [E0105](./errors.md#e0105-undef-tile). A value builtin's content is the other way round: a name there is first the value it names, so a tag wins over a tile of the same name, and is not [E0236](./errors.md#e0236-tile-as-content).
- Example: `text(match m with | A -> "a" | B -> "b")` ← value match
- Example: `button(text="Save", disabled=if busy then true else false)`, `Row(if wide then 2 else 1)` ← value if
- Example: `column(match xs with | Loaded(ys) -> ... | None -> spinner())` ← tile match
- A value builtin's content is a value, and a tile written there is never rendered: a `when` / `for`, a tile's call, or the name of a tile the program defines (`text(column(…))`, `text(Header)`), as the content, in an arm of a value `if` / `match` (`text(if c then Header else "b")`) or as the body of a `let … in`, is [E0236](./errors.md#e0236-tile-as-content). Write the tile as a child of a container — `column(when(c, …))` — or show a value — `text(x.show)`.

### 1.7.2 Invariants

1. **Pure function**: input = (slot set, in argument), output = UI tree
2. Slot writes are not allowed
3. Effect emit is not allowed
4. **Direct recursion is prohibited**. Mutual recursion only when depth can be proven at the type level
5. The iteration target of `for` is only `Map.keys`, `Set.to-list`, or `List`
6. Within the value expressions of tile properties `{...}`, **reading slots is allowed** (for the purpose of fixed capture of event-handler arguments)
7. **Calling `fn` is allowed**

### 1.7.3 Event Handler props

An event handler **takes a reducer name**, and may be written on a user tile as well as on a builtin. On a user tile it is a prop like any other: it is merged onto the node that tile renders — onto each of them, when the body is a `for` that renders a list — so `Btn(onClick=tap)` and `Btn() {onClick: tap}` are the same wiring, and whether it fires is a question about what `Btn` renders. Merged means **joined**: the handler adds to whatever that node already dispatches for the event — a handler written on the builtin itself, one written on another call site the node is the root of, and every `ui.<ev>(<Tile>)` subscription lifted onto it ([§1.6.2](#_1-6-2-selectors)). Each matching reducer runs once, and all of them run in **definition order**, as [§1.6.4](#_1-6-4-invariants) Invariant 3 says of any reducers matching one event; where a handler happens to be written does not decide what runs first. [W0213](./errors.md#w0213-handler-on-inert-tile-warning) asks that question at both kinds of call site, by walking the tile's render tree: a handler on a user tile that renders no kind able to fire it is reported the same way one written on an inert builtin is. A named argument is never the tile's input — that is the positional one — so a tile declaring `in=` still takes it: `Row(onClick=tap, label)` passes `label` as `$1`.

```kumiki snippet
button(text="Save", onClick=saveTodo) {todoId: $1}
```

With `onClick=saveTodo`, the reducer `saveTodo` is called on click. `{todoId: $1}` is delivered to the reducer as `$el.todoId`.

A data prop written on a user-tile call site is merged onto the nodes that tile renders at its root, one prop at a time: it replaces the node's prop of the same name, and every prop the call site does not write — each `aria-*` and `data-*` attribute counted on its own — stays as the tile wrote it, in the rendered element and in `$el` alike. So with `tile Ghost = button(text="Ghost", id="three")`, `Ghost {variant: "ghost"}` keeps the id `three` and `ui.click(Ghost#three)` ([§1.6.2](#_1-6-2-selectors)) fires for it, while `Ghost {id: "x"}` and `Ghost(id="x")` replace that id with `x`. The element takes its `id` from the props, so a control that also keeps `id=` on its node follows the call site too: with `tile Field = input(id="name", bind=q)`, `Field {id: "other"}` renders the input as `#other`. What a builtin renders from its own arguments is not a prop and is not merged: `Ghost(text="Other")` and `Ghost {text: "Other"}` still show `Ghost`, and the call site's `text` reaches `$el` alone. The same goes for an input's `value` and `placeholder`. A `bind=` is such an argument too, and a call site has no use for it as data, so one written there is [E0243](./errors.md#e0243-bind-on-no-control).

The name is resolved in the reducer namespace and only there, whatever its capitalisation: `onClick=Bump` binds the reducer `Bump`, and a name that names no reducer is [E0102](./errors.md#e0102-undef-reducer) — a tile written there included. What capitalisation decides is the shape the parser gives the name, and nothing else; it is not a way to say which layer is meant. A capitalised name written as an event handler (`onClick=`, `onChange=`, …) is a *tile call* on a builtin that does not read its positional argument as content (`box`, `button`, `check`, `radio`, `column`, `image`, …), and a variant tag everywhere else: in a props block, on a value builtin that reads its content from a positional argument such as `link`, and on a user tile.

Because those shapes carry no arguments, the bare name and the argument-less call are one and the same after parsing — `onClick=Bump`, `onClick=Bump()` and `onClick=Bump {}` are the same node, and all three bind the reducer. That holds on every tile a handler is written on as a named argument: on a value builtin that reads its content from a positional argument and on a user tile, the call form `Bump()` / `Bump {}` (or `Bump() {}`) carrying nothing is the variant tag `Bump` is there. A value that carries arguments or props (`onClick=Some(1)`, `onClick=Bump {x: 1}`) is not a name and is [E0201](./errors.md#e0201-type-mismatch).

### 1.7.4 Examples

A tile that takes a positional argument declares its type with `in=` and reads
the argument as `$1`. **`$1` is available only when `in=` is declared** — using
`$1` in a tile with no `in=` is an undefined reference (E0103). Callers pass the
argument positionally: `TodoRow(id)`.

```kumiki fragment
tile TodoCheck in=TodoId = check(value=todos[$1].done) {todoId: $1}

tile TodoRow  in=TodoId
              = row(
                  TodoCheck($1),
                  text(todos[$1].text) {strike: todos[$1].done},
                  button(text="x", onClick=remove) {todoId: $1})

tile TodoList = column(
                  for id in todos.keys
                    when(matchFilter(todos[id], filter),
                      TodoRow(id) {key: id.show}))

tile App      = page(
                  heading("Todos"),
                  NewTodoForm,
                  TodoList,
                  text(itemsLeft.show + " items left"))
```

---

## 1.8 Function Layer (`fn`)

### 1.8.1 Purpose

To reuse pure auxiliary computations under a name. Callable from tile / reducer / other fn.

### 1.8.2 Syntax

```
fn-def      ::= 'fn' identifier
                '(' (fn-param (',' fn-param)*)? ')'
                ('->' type-expr)?               ; return type (inferred if omitted)
                '=' expr

fn-param    ::= identifier ':' type-expr
```

**A `fn` that leaves out `->` returns the type of its body**, read with each parameter at its declared type. A call to it is checked wherever it lands, as a call to a `fn` declaring that type is: with `fn greeting() = "hello"`, `slot n : Int = greeting()` is [E0201](./errors.md#e0201-type-mismatch), and a member read off the call answers from that type. Two kinds of `fn` without `->` have no result type, and nothing is checked against what a call to them returns, though the call's arguments are still checked against the parameters: one whose body's own type the checker cannot decide — an empty `{}`, or a record read by a computed key — and one on a loop of calls, which reaches itself again directly or through other `fn`s ([E0006](./errors.md#e0006-fn-cycle)). Every `fn` on such a loop is without a type unless it declares `->`, whichever of them a call reaches first. A `fn` that calls into a loop from outside it is read from its body like any other, with the loop's `fn`s answering no type.

### 1.8.3 Invariants

1. **Pure function**: input = arguments only, output = value only
2. **Reading/writing slots is prohibited** (receive them via `fn` arguments)
3. **Effect emit is prohibited**
4. **lvalue not allowed** (no assignment)
5. **Calling other fn is allowed**, **direct recursion is prohibited**, mutual recursion only when depth can be proven at the type level

### 1.8.4 Examples

```kumiki fragment
fn matchFilter(t: Todo, f: Filter) -> Bool
   = match f with
       | All     -> true
       | Active  -> not t.done
       | Done    -> t.done

fn itemsLeft(ts: Map(TodoId, Todo)) -> Int
   = ts.filter(not $2.done).size

fn visiblePosts(posts: Map(PostId, LoadResult(Post)), tag: Option(Text)) -> List(PostId)
   = posts.entries
          .filter(matchPostTag($2, tag))
          .sort-by(loadedAt($2))
          .map($1)

fn matchPostTag(lr: LoadResult(Post), tag: Option(Text)) -> Bool
   = match (lr, tag) with
       | (Loaded(p), Some(t)) -> p.tags.find($1 == t).is-some
       | (Loaded(_), None)    -> true
       | _                    -> false
```

### 1.8.5 Calling from tile / reducer

```kumiki fragment
tile TodoList = column(
                  for id in todos.keys
                    when(matchFilter(todos[id], filter), TodoRow(id)))

tile Counter  = text("Left: " + itemsLeft(todos).show)

reducer normalize
    on=ui.click(NormalizeBtn)
    do= todos := normalizeAll(todos)

fn normalizeAll(ts: Map(TodoId, Todo)) -> Map(TodoId, Todo)
   = ts.map($2.copy(text=$2.text.trim))
```

**A declared `fn` wins over a built-in function of the same name.** A call `name(…)` is to the program's own `fn` when it declares one under that name, and to the [built-in function](./stdlib.md#_2-4-built-in-functions) otherwise. That holds for every built-in a call names without a qualifier: `random`, `fmt`, `panic`, `file-url`, `prefers-dark`, `trace`, and `run-reducer` in a [property-test invariant](./testing.md#_8-3-property-tests). `now` is a reserved word, so no `fn` can be named it. With the `fn` declared, every call of the name is checked against the `fn`'s signature and runs its body: in a tile, a reducer, another `fn`, a test body, and a fragment position that names the `fn` ([§1.8.6](#_1-8-6-partial-application-and-higher-order-functions)). The chained spelling `….run-reducer(r)` stops being the built-in too, and is a method nothing has ([E0801](./errors.md#e0801-unimplemented-method)). Apart from the reducer statement below, the built-in is then out of that program's reach, so a program that needs both gives its `fn` another name.

An effect or a type is different. The runtime supplies the values of a standard effect or type itself, so a program's declaration under that name cannot take effect the way a `fn`'s does. A built-in function is the compiler's to check and to lower, so it can honour the declaration, and a built-in added later cannot break a program that already has a `fn` of that name.

**A binding of the same name does not hide a `fn` either.** Inside `for tag in names`, a match arm's `Some(tag)`, a `let tag`, or a parameter `tag`, a call `tag(…)` is still to the `fn` `tag`, since a binding holds a value and no value can be called. The name without parentheses is the binding, in a fragment position too: there `xs.map(tag)` maps each element to the binding's value.

`panic(message)` written on its own as a reducer statement is the statement form rather than a call, since a `fn`'s value would have nowhere to go there. It stops the reducer whatever the program declares.

### 1.8.6 Partial Application and Higher-Order Functions

Since there are no lambdas, passing higher-order functions uses either a "fn name" or an "expression fragment":

```kumiki snippet
items.map(double)         # registered fn name
items.map($1 * 2)         # expression fragment ($1 is the element)
items.filter(matchFilter($1, filter))  # embed a fn call in an expression fragment
```

Partial application is **written explicitly** (no currying):

```kumiki snippet
fn isActiveOnly(t: Todo) -> Bool = matchFilter(t, Active)
items.filter(isActiveOnly)
```

A fn name in a fragment position is the call the method makes with the fragment's positionals: `items.map(double)` is `items.map(double($1))`, and `xs.fold(0, add)` is `xs.fold(0, add($1, $2))`. It is the **only** position a bare fn name is right — a fn is not a value, so `label` written where a value goes is [E0127](./errors.md#e0127-fn-as-value), and the call is `label()`. The positions, and how many positionals each binds, are listed under E0127.

**The type of each positional** is what the method hands the fragment, read off the receiver's type, or, for `fold`'s accumulator, off the init's type and the fragment's result type:

| Method | Receiver | `$1` | `$2` |
|---|---|---|---|
| `filter`, `map`, `find`, `sort-by`, `to-map`, `group-by` | `List(T)` | the element, `T` | — |
| `filter`, `map` | `Option(T)` | the value, `T` | — |
| `map` | `Result(T, E)` | the `Ok` value, `T` | — |
| `filter`, `map` | `Map(K, V)` | the key, `K` | the value, `V` |
| `filter` | `Set(T)` | the member, `T` | — |
| `fold(init, f)` | `List(T)` | the accumulator, the wider of the init's type and `f`'s result | the element, `T` |
| `flat-map` | `Option(T)`, `Result(T, E)` | the value, `T` | — |
| `update(k, f)` | `Map(K, V)` | the current value, `V` | — |
| `map-err` | `Result(T, E)` | the error, `E` | — |

Under `filter`, `map`, `find`, `sort-by`, `to-map` and `group-by`, a `T` that is a `Tuple(A, B)` — what `.entries` produces — is taken apart: `$1` is `A` and `$2` is `B` ([Stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)). A `Set`'s member is not: it is `$1` whole, as a `Map`'s key is. A positional is checked like any value of its type, and a fn name is checked as the call it stands for: with `fn loud(t: Text)`, `xs.map(loud($1))` over a `List(Int)` is [E0201](./errors.md#e0201-type-mismatch), and so is `xs.map(loud)`. `xs.fold(0, f)` checks `f`'s first parameter against the accumulator and its second against the element. The accumulator's type is the wider of the init's type and the fragment's result type — the one the other is assignable to, and the init's when each is assignable to the other, unless the result fills a `?` the init's type leaves (`[]` is a `List(?)`, `None` an `Option(?)`), where it is the result's — and `$1` has it at every step: over a `List(Float)`, `ps.fold(0, $1 + $2)` has a `Float` accumulator, an `Int` widening to a `Float`; [Stdlib §2.2.3](./stdlib.md#_2-2-3-list-t) says how far a widening goes. Where neither fits the other, the accumulator has the init's type and the fragment is [E0201](./errors.md#e0201-type-mismatch), reported at the fragment, or at the `fn`'s name when it is named bare: from an `Int` init, both `xs.fold(0, $1.show)` and `xs.fold(0, f)` with `fn f(acc: Int, x: Int) -> Text` are E0201. A fragment whose result type the checker cannot decide is checked against nothing, so a later step can still be handed another type: `xs.fold(0, r[k])` passes, since a record read by a computed key has no type. An init of `{}` takes its type from the place the `fold` lands in or from what the fragment does with `$1`, and is [E0246](./errors.md#e0246-untyped-fold-init) where neither says ([Stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)).

A positional whose type the checker cannot decide has none, and nothing is checked against it: over a receiver whose type is not decided (a type parameter, the result of a `fn` with no `->` whose body's type is not decided) and for a `Map` key or a `Set` member that does not read back as its type — a `Bytes` one, or one whose type is a type parameter, is handed over as the string it is stored under.

**The type of the call** is built from the receiver's type and the fragment's result. `map` answers the receiver's container with the result where the value the fragment replaces was. Each answers:

| Call | Receiver | Its type |
|---|---|---|
| `map(f)` | `List(T)`, `Option(T)` | `List(R)`, `Option(R)`, for `f`'s result `R` |
| `map(f)` | `Result(T, E)`, `Map(K, V)` | `Result(R, E)`, `Map(K, R)` |
| `map-err(f)` | `Result(T, E)` | `Result(T, R)` |
| `flat-map(f)` | `Option(T)`, `Result(T, E)` | the container `f` answers, `Option(R)` or `Result(R, E)` |
| `fold(init, f)` | `List(T)` | the accumulator's type |
| `zip(other)` | `List(T)` | `List(Tuple(T, U))`, for an `other` that is a `List(U)` |
| `to-map(f)`, `group-by(f)` | `List(T)` | `Map(R, T)`, `Map(R, List(T))` |

So the call is held to the place it lands in, and a member chained after it to the type it has. Into a `List(Int)` slot, `xs.map($1.show)` is [E0201](./errors.md#e0201-type-mismatch) at `$1.show`, where the answer is written, and `xs.zip(ts)` is E0201 at the call; `xs.map($1 * 2).push("w")` is E0201 at `"w"`. A fragment of `map`, `map-err`, `flat-map`, `to-map` or `group-by` whose result type the checker cannot decide leaves a `?` in its place: the call is still a `List`, an `Option`, a `Result` or a `Map`. So does an `other` of `zip` whose type it cannot decide; one it knows to be no `List` is E0201 at the argument, as in `xs.zip(5)`. A `fold` has the accumulator's type only where its fragment is known to answer it: one whose fragment's result type the checker cannot decide, and one whose fragment is itself reported, have no type, so `xs.fold(0, r[k])`, where `k` is a `Text`, lands in a `Text` as in an `Int`. Over a program's own union that reads as an `Option` or a `Result` ([Stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)), `flat-map` answers the union, and `map` and `map-err` answer the `Option` or `Result` it reads as. What `map` and `map-err` build is a `Some`, a `None`, an `Ok` or an `Err`, so it is a value of each union with those variants too, as the variant written out is: over `type Pick = Some(Int) | None`, `pick.map($1 + 1)` lands in an `Option(Int)` and in a `Pick`. What a `fold` answers is its init or an answer of its fragment, so it is a value of each union that holds every variant either is written as: `xs.fold(None, Some($2))` lands in a `Pick`, and is E0201 into a `type Slot = Some(Int) | Nope`, which has no `None`. What a call answers on a receiver that leaves a type open ([Stdlib §2.2](./stdlib.md#_2-2-collection-methods)) is the receiver's value or one the call places beside it, and lands the same way: where `o` is a `None`, `o.or(Some(1))` lands in a `Pick`, and is E0201 into a `Slot`.

---

## 1.9 Expression Language

The common expressions used in the right-hand side of a reducer's `do=`, inside a tile, and in the body of a fn.

```
expr        ::= literal
              | qname                          ; slot, let-binding, fn-arg, builtin reference
              | expr '.' field-name            ; field access
              | expr '[' expr ']'              ; index
              | expr binop expr
              | unop expr
              | 'if' expr 'then' expr 'else' expr
              | 'match' expr 'with' match-arm+
              | 'let' identifier '=' expr 'in' expr
              | call
              | expr '.' 'copy' '(' field-name '=' expr (',' field-name '=' expr)* ')'
              | record-lit
              | collection-lit
              | '(' expr ')'

call        ::= qname '(' (expr (',' expr)*)? ')'
record-lit  ::= '{' (field-init (',' field-init)*)? '}'
field-init  ::= field-name ('=' | ':') expr | field-name
field-name  ::= identifier | reserved-word     ; §1.2.2, except true / false / now / null
collection-lit ::= '[' (expr (',' expr)*)? ']'
                 | '{' (entry (',' entry)*)? '}'
entry       ::= expr ':' expr

match-arm   ::= '|' pattern '->' expr
pattern     ::= identifier                            ; a union variant, or a binding name
              | identifier '(' bind (',' bind)* ')'   ; variant; each bind takes any payload
              | '(' pattern (',' pattern)* ')'        ; tuple
              | '_'                                   ; wildcard

binop       ::= '+' | '-' | '*' | '/' | '%'
              | '==' | '!=' | '<' | '>' | '<=' | '>='
              | '&' | '|'
unop        ::= '-' | '!'
```

**A `{ … }` literal is a record when its first key is a field name, and a Map otherwise.** A field name is an identifier or any reserved word except the four that are an expression on their own — the values `true`, `false` and `now`, and `null`, which is no value at all. It is the same name wherever a record's field is written, a record type, an assigned path (`rec.type := v`) and a `.copy(type=v)` as much as a literal, so `type Event = {id: Int, type: Text}` describes a JSON object with a `type` key. So `{type: ui.click, target: Go}` and `{for: "name"}` are records. Those four are keys. `{true: "on", false: "off"}` is a `Map(Bool, Text)`, the same Map `{(true): "on", false: "off"}` writes, and `{now: "start"}` is a `Map(Time, Text)`. `{null: 1}` is a Map too, and its key is [E0235](./errors.md#e0235-null-value). Any other first key — a string, a number, `Some(1)`, a name in parentheses `(k)` — makes the literal a Map as well. The first key decides for the whole literal: `{a: 1, true: 2}` is a parse error at `true`, which is a value, not a record field name. `{true}` and `{true = 1}` are the same parse error: a Map key is followed by `:`, so a `true` followed by `,`, `=` or `}` stands where a field name goes. A `null` in any of these places is a parse error too, and its message says `null` is not a value either.

An `if` and a `match` evaluate to one of their branches, so **every branch has to fit where the expression lands**. `p := match ou with | Some(id) -> id | None -> p` is [E0201](./errors.md#e0201-type-mismatch) at the `Some` arm when `ou` is an `Option(UserId)` and `p` a `PostId` — each arm is read with the types its pattern binds, exactly as `p := ou.get-or(p)` is. Where nothing declares a type (a `let`, an operand), the expression has its branches' common type. When the branches disagree, that is the base they share, with the nominal dropped: a `UserId` branch beside a `PostId` branch gives `Text`. An `Int` branch beside a `Float` one gives `Float`, the type an `Int` widens to, as `1 + 1.5` is a `Float`. A `List` literal's elements, and a `Map` literal's keys and its values, meet the same way: `[1, 1.5]` is a `List(Float)`. A branch that leaves a `?` open meets one that decides it as the decided type, whichever is written first: `if b then None else Some(1.5)` and `if b then Some(1.5) else None` are both `Option(Float)`, and `[None, Some(1.5)]` is a `List(Option(Float))`. A branch written as a tag that a union of the program's own holds is that union's value too ([§1.3.2](#_1-3-2-built-in-generic-types)), so beside branches holding that union's values it meets them as that union: with `pick` a `Pick` (`type Pick = Some(Int) | None`), `if b then pick else None` and `if b then None else pick` are both `Pick`, and `[None, pick]` is a `List(Pick)`. Where every branch is written as a tag, there or inside a record or a container, the value is each union's that holds all of those tags: `if b then {at: Some(1)} else {at: None}` is a value of `{at: Pick}`, and not of a record whose union has no `None`. The `if` then has `Pick`'s members, so `(if b then pick else None).get-or(7, 9)` is [E0213](./errors.md#e0213-call-arity-mismatch) as `pick.get-or(7, 9)` is. A branch holding an `Option(Int)` written as no tag, such as an `Option(Int)` slot, shares no base with `pick`. A generic union's parameter that its values leave open is what the tags written beside them make it: with `type Tri(T) = Some(T) | None | Other`, `if b then Other else Some(1)` is a `Tri(Int)`, and `[Other, Some(1), Some("x")]` and `[Other, None]`, whose tags make the parameter two types that do not join or nothing, have no element type. A list literal beside a `Set` is read as a `Set`, so with `tags` a `Set(Text)`, `if b then [] else tags` is one. A branch that shares no type with the ones before it is [E0201](./errors.md#e0201-type-mismatch). When one branch's type cannot be decided, the expression has no type and nothing is reported against it. The parts of an effect's `map-request`, of a built-in's prop and of a built-in's content are read one at a time, so each may have a type of its own.

A `let x = v in body` evaluates to its body, read with `x` bound to `v`'s type, so the body is what lands where the expression is written: `fn label(n: Int) -> Text = let m = n + 1 in m` is [E0201](./errors.md#e0201-type-mismatch) at `m`, and `… in m.show` checks. Where nothing declares a type, the expression has its body's type, and a member read off it is that type's member: `(let b = box in b).size` on a record with a `size` field reads the field.

Since a `match` evaluates to one of its arms, it needs **an arm for every value of the scrutinee's type**: each variant of a union (`None` and `Some` of an `Option`, `Ok` and `Err` of a `Result`) and each combination of a tuple's items. A variant pattern's binds take any payload, so `Some(v)` covers every `Some`; `_` and a name cover everything. `Bool`, `Int`, `Text`, records and lists have no variants to name and there are no literal patterns ([§1.9.1](#_1-9-1-prohibitions)), so `_` or a name is what covers them. A `match` whose arms leave a value out is [E0227](./errors.md#e0227-non-exhaustive-match), which names each value as the pattern that would match it (`Blue`, `None`, `(Some(_), Green)`). Where the scrutinee's type cannot be decided, for example `$el`, whose props the checker does not type, or a record read by a computed key, a value no arm matches is a **panic** ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)). In a reducer, its writes roll back and `app.error` runs. During a render, the nearest `error-boundary` takes it; with none, the app shows the panic in place of the page, and `app.error` does not run. A value `match` never evaluates to anything but one of its arms.

**A payload position only binds.** `Wrap(c)` matches every `Wrap` and names its payload `c`; a variant written there, `Wrap(Red)`, would be one more name and match every `Wrap` too, so a bind that starts with a capital letter is [E0130](./errors.md#e0130-capitalised-bind). Tell a payload's variants apart with a `match` on the bind, in parentheses where another arm follows it. The items of a tuple are patterns of their own, so a tuple tells several payloads apart at once:

```kumiki snippet
match w with
  | Wrap(c) -> (match c with | Red -> "red" | _ -> "another color")
  | Empty   -> "empty"

match p with
  | Both(a, b) -> (match (a, b) with | (Red, Red) -> "both red" | _ -> "not both red")
  | Neither    -> "neither"
```

A `match` statement in a reducer body ([§1.6.1](#_1-6-1-syntax)) and a `match` in tile position ([§1.7.1](#_1-7-1-syntax)) are not values, and may leave a value out: a statement `match` that no arm matches runs none of its arms, as an `if` statement without `else` runs nothing on a false condition, and a tile `match` that no arm matches renders an empty `text`. Since a value left out is more often forgotten than meant, `check` warns of it ([W0232](./errors.md#w0232-partial-match-warning)), naming each value as E0227 does, so a variant added to a union is reported at every `match` that has no arm for it. To leave the rest out on purpose, end the `match` with `| _ -> ()`: `()` is the statement that does nothing, and the tile that renders nothing.

**A `match` that ends an arm takes every arm written after it.** Its arms go on for as long as a `|` follows, and the layout does not end them: line breaks and indentation are not read. In `match x with | Red -> match y with | Small -> 1 | Large -> 2 | _ -> 3`, `| _ -> 3` is the third arm of `match y`, and `match x` has the one arm `Red`. The same holds wherever the inner `match` is the last thing written in the arm, for example the right operand of an operator, the operand of a prefix `-` or `!`, an `else` branch, the `then` of an `if` statement without `else`, a `let … in` body, the body of a `for` written without braces, the right-hand side of a statement (`n := match …`, `let v = match …`), or the last statement of an arm. To give the arms after it to the outer `match`, close the inner one off before them. As a value, put it in parentheses: `| Red -> (match y with | Small -> 1 | Large -> 2) | _ -> 3`. As a statement, put the arm's statements in braces, ending with the inner `match`: `| Red -> { m := 0  match s with | Small -> n := 1 | Large -> n := 2 } | _ -> n := 3`. Braces around the inner `match` alone close it too, since a block is a statement. A tile has no parentheses, so move the inner `match` into a tile of its own and name that tile in the arm. An arm the inner `match` takes after its arms above already match every value can never be reached, and `check` warns at the first such arm ([W0219](./errors.md#w0219-unreachable-nested-arm-warning) says when). A value `match` that this leaves without an arm for some of its values is [E0227](./errors.md#e0227-non-exhaustive-match), and its message then says that the `match` ending its last arm takes the arms written after it.

### 1.9.1 Prohibitions

- **Lambda expressions prohibited**
- **`try/catch` prohibited**
- **`null` / `undefined` prohibited** — `null` is [E0235](./errors.md#e0235-null-value); a value that may be absent is an `Option`
- **`while` loops prohibited**
- **Assignment expressions prohibited** (`:=` is a statement and cannot be used within an expression)
- **Literal patterns prohibited.** A `match` pattern is a union variant, `Variant(binds)`, a tuple, a binding name, or `_` — **only**. Patterns matching against a literal value (`match s with | "Overdue" -> … | "Today" -> …`, or numeric/bool literals) are **not supported** and fail to parse. `match` is for destructuring a *union/variant*, not for branching on a `Text`/`Int`/`Bool` value. To branch on a value, use `if/else` (or chained `if`), or model the cases as a union type and match on that:

```kumiki snippet
# ❌ literal patterns — not supported
match label with | "Overdue" -> red | "Today" -> amber | _ -> gray

# ✅ branch on a value with if/else
if label == "Overdue" then red else if label == "Today" then amber else gray

# ✅ or lift the cases into a union and match the variant
type Urgency = Overdue | Today | Later
match urgency with | Overdue -> red | Today -> amber | Later -> gray
```

### 1.9.2 Alternatives to Higher-Order Functions

```kumiki snippet
items.map($1 * 2)                          # expression fragment
items.map(formatPrice)                     # fn name
items.filter(matchFilter($1, filter))      # fn call
items.fold(0, $1 + $2.price)               # ($1: acc, $2: elem)
```

### 1.9.3 Short-Circuit Evaluation

`&` and `|` use short-circuit evaluation.

### 1.9.4 Operator Types

Every operator's operand and result types, which the compiler checks
([E0201](./errors.md#e0201-type-mismatch)):

| Operator | Operands | Result |
|---|---|---|
| `+` | `Text` on either side | `Text` — concatenation; the other side is stringified |
| `+` `-` `*` `%` | both numeric | `Float` if either operand is `Float`, else `Int` |
| `/` | both numeric | **`Float`, always** |
| `<` `>` `<=` `>=` | both numeric, both `Text`, or both `Time` | `Bool` |
| `&` `\|` | both `Bool` | `Bool` |
| `==` `!=` | any two values, unless they are a `Set` and a `List` or carry two different nominal identities | `Bool` |
| unary `-` | numeric | the operand's type |
| unary `!` | `Bool` | `Bool` |

`/` is `Float` even between two `Int`s. It is JavaScript's `/` at runtime — `5 / 2`
is `2.5`, not `2` — so an `Int` result type would be a promise the runtime does not
keep, and `fn half(x: Int) -> Int = x / 2` is rejected. Take `.to-int` (truncating,
[stdlib §2.2.7](./stdlib.md#_2-2-7-int-float)) where a whole number is wanted, or
declare the `Float`.

`==` compares **by value**. Kumiki values are immutable
([§1.6.3](#_1-6-3-lvalue-semantics)), so a program has no reference
identity it could mean to compare: two Lists, tuples, records, Maps or variants
are equal when what they hold is equal, all the way down — `xs == []` on an empty
list, `(0, 0) == (0, 0)` and `Some({x: 1}) == Some({x: 1})` are `true`,
`[1, 2] == [2, 1]` is `false`. A record's fields and a Map's entries compare
regardless of the order they were written in. `NaN` is `==` to nothing, itself
included, and so is a value that holds one, however deep, in a field, an
element, a payload or a `Map`'s value: on a slot `s` holding `{k: 0.0 / 0.0}`,
`s == s` is `false`, as `s.k == s.k` is. A `NaN` in a `Map`'s key compares as
the key it is stored under, so a `Map` keyed by `0.0 / 0.0` is `==` to itself.
`!=` is the negation. `List.contains` and `List.unique` ask the same question
([stdlib §2.2.3](./stdlib.md#_2-2-3-list-t)). The test layer's comparisons ask
it too, except that a test takes `NaN` as the same as `NaN`
([testing.md §8.2.2](./testing.md#_8-2-2-wildcards)).

Two `Set`s are equal when they hold the same members, whatever order they were
added in. Where the other operand has a `Set`, a list literal is read as a `Set`
([stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)): `selected == []` asks whether the `Set` named
`selected` is empty, and `Some(selected) == Some(["a"])` whether `"a"` is its one
member. A `Set` is equal to no value that is a `List`, so comparing the two is
[E0201](./errors.md#e0201-type-mismatch): compare the `Set` with the List's `.to-set`.

`==` is total over every *shape* — an `Int` and a `Text`, an `Option` and its
`None` — but for a `Set` beside a `List`, and for `nominal`. Two declarations over one base are
two types ([§1.3.5](#_1-3-5-type-canonicalization)), so comparing them is the
same mistake as assigning one to the other and is the same error:
`postId == userId` is [E0201](./errors.md#e0201-type-mismatch), exactly as
`postId := userId` is. Ordering refuses the pair for that reason as well as for
the family one — `cents < yen` shares the number family and is still E0201.

The comparison is refused only when **both** sides carry a nominal name and
neither was declared as the other, which is the assignment rule read
symmetrically: a value with no identity of its own compares with any nominal
over it, so `cents == 0` and `postId == ""` stand as the assignments do, and a
`Deep` declared `nominal Cents` compares with a `Cents` in either order.
Converting is the same `fn` through the shared base that an assignment needs.

The identity is read at the **top level** of each operand only. A nominal inside
a type argument, a container or a record field is invisible here, which is where
the operators and assignment part company: `List(Cents) := List(Yen)` is
[E0201](./errors.md#e0201-type-mismatch), and `lc == ly` on the same pair is not
reported. That silence is a missing diagnostic rather than a wrong one, which is
the reading every rule in the check keeps.

`EffectId` is outside this table: only `==` and `!=` apply to it
([E0204](./errors.md#e0204-effect-id-misuse)).

`Decoder` is outside it too: no operator applies to a `Decoder`, nor `==` and
`!=` to a value that holds one. A `Decoder.Json(T)` is its `T`'s check, the same
function for the same `T`, and the `"json"` sentinel for every argument that
names no type, so `Decoder.Json("a") == Decoder.Json("b")` would be `true` and
`Decoder.Json(Int) == Decoder.Json(Text)` `false`. Each
is [E0201](./errors.md#e0201-type-mismatch): `d == Decoder.Text` is
`Operator "==" cannot compare Decoder with Decoder: a Decoder has no equality`,
and on a `{d: Decoder}` the message names the type that holds it. Ask an
`Option(Decoder)` `.is-some` or `.is-none`, and a `List(Decoder)` `.is-empty`.
`List.contains` and `List.unique` compare elements as `==` does, so on a
`List` whose element type is or holds a `Decoder` each is E0201 too:
`ds.contains(d)` is
`".contains" cannot compare elements of type Decoder: a Decoder has no equality`.
A `Set`'s and a `Map`'s members compare keys, and no key type holds a
`Decoder`: one written is [E0204](./errors.md#e0204-effect-id-misuse), and so
is a Map literal keyed by one, such as `{Decoder.Text: 1}`
([stdlib §2.2.2](./stdlib.md#_2-2-2-set-t)).

---

## 1.10 Namespaces and Reference Resolution

- **A flat global namespace**
- A separate namespace per layer
- References are **written by name** and resolved within the layer the place calls for. A definition also has a content-hash, in which a reference counts as the hash of what it names
- Rename = an op that gives a definition a new name and updates the references to it. The hash of the definition, and of every definition referencing it, stays the same

→ [AI Editing](./ai-edit.md)

---

## 1.11 content-hash Computation

```
hash(def) = sha256(
    canonical(def.body)
  ⊕ hash(direct-dependency-1)
  ⊕ hash(direct-dependency-2)
  ⊕ ...
)
```

---

## 1.12 Application Entry (`app`)

```
app-def    ::= 'app' identifier
               'caps'   '=' '[' (capability-name (',' capability-name)*)? ']'
               'routes' '=' route-map
               ('init'  '=' '[' emit-list ']')?
               ('theme' '=' identifier)?
               ('http'  '=' http-config)?
               ('meta'  '=' meta-config)?
               ('indexed-db' '=' idb-config)?
               ('analytics'  '=' analytics-config)?

route-map  ::= '{' route-entry (',' route-entry)* '}'
route-entry ::= string '->' identifier        ; to a tile name
              | string '->>' string           ; static redirect
emit-list  ::= (effect-call (',' effect-call)*)?
effect-call ::= identifier '(' (expr (',' expr)*)? ')'   ; as after `emit`, whatever the case of the name
```

→ [Routing](./routing.md), [HTTP / Storage](./http.md)

```kumiki fragment
app TodoApp
    caps   = [storage.read, storage.write, http.get]
    routes = {"/" -> TodoList, "/todo/:id" -> TodoDetail, "/404" -> NotFound}
    init   = [loadTodos()]
    theme  = DefaultTheme
```

An `init` entry calls an effect whatever the case of its name: `init = [Audit(n)]` calls the effect `Audit`, as `emit Audit(n)` does, rather than building a variant, and `Audit()` calls one whose `in=` is `Unit`. A name written bare, `Audit` or `loadTodos`, is no call ([E0104](./errors.md#e0104-undef-effect-init-not-effect-call)).

### 1.12.1 When `init` arguments are evaluated

An `init` entry is an effect call, and its arguments are ordinary expressions — a slot reference included. They are evaluated **once**, when the app object is constructed, and the resulting values are never re-read: a later change to a slot is not reflected in an argument already captured.

What a slot reference sees at that moment is its **declared default**. `route` is the exception — it is maintained by the runtime and does not exist yet, so `init = [load(route.path)]` is a compile error ([E0120](./errors.md#e0120-route-in-app-init)), as is `$route`, which the runtime does not bind here either. Take the route from a `route.enter` reducer instead.

The restriction is on what an argument **reaches**, not on how it is written: `init = [load(here())]` where `fn here() -> Text = route.path` is the same error, reported at the call with the chain that gets to the route. A `fn` that reads the route stays legal everywhere else — a tile, a reducer and an effect's `map-request` all run after the mount that installs it.

`now` is available and is captured the same way: it evaluates to the moment the app object was built, not to the moment the effect runs. An entry that needs the time of its own dispatch should take it in the reducer that handles the result.

There is no reducer around these arguments either, so an `emit` expression is not available in one ([E0305](./errors.md#e0305-fn-impurity)): the entry itself is the dispatch.

An argument that panics does not stop the app object from being built: the entry holds the panic in its arguments' place, and the mount reports it where it would dispatch the entry, as it reports a panic in the entry's `latest-per-key` key ([HTTP §6.4](./http.md#_6-4-cancellation)) — to `console.error` and to `app.error` under `category: "effect"` with `location` `effect "<name>"`, and with an `episode-id` that is `None` unless the host's episode logger has an episode open as the mount runs ([Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)). That entry's request does not run; the other entries are still dispatched, and the app mounts. `renderToString` reports it the same way and records it as a `panic` step in the bootstrap episode, and the mount that hydrates the page, which runs no `app.init`, does not report it again.

---

## 1.13 Counterexamples

```kumiki snippet
# ❌ local state
tile Foo = let x = 0 in button(text=x.show)   # a tile body has no `let`: a parse error here, E0128 as a child

# ❌ direct effect call
reducer r on=ui.click(B) do= http.get("/")   # emit required

# ❌ lambda
button(onClick=(() -> count + 1))            # not allowed, only a reducer name

# ❌ null
type User = {name: Text | null}              # use Option(Text)

# ❌ arbitrary predicate
type Even = Int where ($1 % 2 == 0)          # registered predicates only

# ❌ reading a slot inside a fn
fn current() = todos                          # receive it via a fn argument

# ❌ CSS attribute selector
reducer r on=ui.change(input[type=file]) do= ...   # write it by tile name

# ❌ literal match pattern
match status with | "open" -> ... | "closed" -> ...   # a pattern is a variant, Variant(binds), a tuple, a binding name or _; use if/else or a union (Prohibitions)

# ❌ a match with no arms
tile Width = match size with                          # every match takes one `| pattern -> …` arm or more, in every position: a parse error at the `match`

# ❌ $1 in a tile with no in=
tile Row = card(text(issues[$1].title))               # E0103: declare `tile Row in=IssueId = …` (Positional Binding / Examples)

# ❌ a tile call inside the props block
link(to="/x") {text("Home")}                           # `{...}` is key:value props only; pass the label as text="Home" (Syntax)
```

---

## 1.14 Complete Example: Counter

```kumiki
type N      = nominal Int where between(0, 999)
slot count  : N    = 0

reducer inc   on=ui.click(IncBtn)   do= if count < 999 then count := count + 1
reducer dec   on=ui.click(DecBtn)   do= if count > 0   then count := count - 1
reducer reset on=ui.click(ResetBtn) do= count := 0

tile IncBtn   = button(text="+")
tile DecBtn   = button(text="-")
tile ResetBtn = button(text="reset")

tile App = column(
             heading("Count: " + count.show),
             row(DecBtn, ResetBtn, IncBtn) {gap: "sm"})

app Counter
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
```

→ [Standard Library](./stdlib.md), [Routing](./routing.md), [apps/01-counter](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/apps/01-counter/app.kumiki)
