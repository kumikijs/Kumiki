# Testing

Kumiki testing comes in **three kinds**:

1. **reducer test** — since reducers are pure functions, verify with inputs and expected outputs
2. **effect mock** — mock at the capability guard boundary to verify dispatcher behavior
3. **episode replay** — replay a production trace with mock effects to detect regressions

All are written within the Kumiki language (no external test framework required).

## 8.1 The Test Definition Layer

```
test-def ::= 'test' identifier '=' test-expr
test-expr ::= reducer-test | tile-test | episode-test | property-test
```

A `test` definition is **the sixth layer**. It stands in the program beside the definitions it tests, and is run with `kumiki test`. It is not included in the production build.

> **Implementation status.** Implemented: `reducer-test`, `tile-test`, `property-test` ([Property Tests](#_8-3-property-tests)), and `episode-test` ([Episode replay](#_8-6-episode-replay)) backed by the runtime [Episode Loop](./runtime.md#_10-5-episode-loop); the `kumiki test` runner with name / `prefix*` filtering, per-test **timings** (`(1ms)` / `(100 cases, 23ms)`), `--coverage`, and `--watch`; `kumiki fix --auto-patch <test-name>` ([Fixing from a failing test](#_8-7-2-fixing-from-a-failing-test)); `expect` **wildcards** (`<any-id>` / `<slots.X>`, [Wildcards](#_8-2-2-wildcards)); and **effect-result mocks** inside `reducer-test` (`given.mocks`, [Effect mock](#_8-5-effect-mock)). The runner prints `PASS` / `FAIL` lines plus `expected` / `actual` / `diff at <path>` and — when it can isolate a scalar leaf — the value arrow (`"a" -> "b"`) on failure.

### 8.1.1 The names a test body writes

A test body is a schema, not an expression, so each position is resolved as
what it is:

| Position | The name is | Reported as |
|---|---|---|
| a `given.slots` / `expect.slots` key | a slot | [E0103](./errors.md#e0103-undef-ref-undef-slot) |
| `given.event.target`, when `type` is a `ui.*` one, or is left out in a test of a `ui.*` reducer | a tile | [E0105](./errors.md#e0105-undef-tile) |
| the tile of a `given.event.type` that is `tile.mount(<tile>)` / `tile.unmount(<tile>)` | a tile | [E0105](./errors.md#e0105-undef-tile) |
| `given.event.type`, when it is an effect's outcome (`<effect>.<outcome>`) | an effect, declared or standard, and one of its two outcomes | [E0104](./errors.md#e0104-undef-effect-init-not-effect-call), [E0108](./errors.md#e0108-undef-member) |
| `given.event.type` and `target` | an event a reducer the test runs runs on, and what that reducer's trigger aims at: a tile, or a timer's `name=` | [E0716](./errors.md#e0716-test-event-mismatch) |
| an `expect.effects` entry | an effect, declared or standard | [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) |
| a `mocks` key, a `reducer-test`'s or an `episode-test`'s | an effect, declared or standard | [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) |
| every expression — a slot value, `given.in`, `expect.panic`, an `invariant`, a mock payload, an `episode-test` `expect` | whatever the expression layer says | E0103, E0116, … |
| `expect.panic` | a `Text`, the part of the panic message the test asks for, and not `""` | [E0201](./errors.md#e0201-type-mismatch), [E0718](./errors.md#e0718-test-expects-nothing) |
| `no-panics` / `no-errors` in an `episode-test`'s `expect` | the literal `true` | [E0201](./errors.md#e0201-type-mismatch), [E0718](./errors.md#e0718-test-expects-nothing) |
| a `delay` mock's milliseconds | an `Int`, a count of milliseconds | [E0201](./errors.md#e0201-type-mismatch) |
| a slot value (in `given.slots`, `expect.slots` or `slots-equal`), an `expect.effects` argument, a `given.mocks` payload | a value of the slot's declared type, the effect's `in=` type, the effect's `out=` half | [E0201](./errors.md#e0201-type-mismatch), [E0213](./errors.md#e0213-call-arity-mismatch), [E0214](./errors.md#e0214-missing-record-field), [E0215](./errors.md#e0215-unknown-record-field), [E0216](./errors.md#e0216-unknown-variant) |
| a `given.event` field, when the test runs a reducer whose `$event` has a type | a field of that type, holding a value of the field's type | [E0108](./errors.md#e0108-undef-member), [E0201](./errors.md#e0201-type-mismatch), [E0213](./errors.md#e0213-call-arity-mismatch), [E0214](./errors.md#e0214-missing-record-field), [E0215](./errors.md#e0215-unknown-record-field), [E0216](./errors.md#e0216-unknown-variant) |
| a `given.event` field, when the test runs a reducer an effect's outcome triggers | `value` on `.ok` or `error` on `.err`, and `key`, holding a value of the type the trigger's bind has | [E0108](./errors.md#e0108-undef-member), [E0201](./errors.md#e0201-type-mismatch), [E0213](./errors.md#e0213-call-arity-mismatch), [E0214](./errors.md#e0214-missing-record-field), [E0215](./errors.md#e0215-unknown-record-field), [E0216](./errors.md#e0216-unknown-variant) |
| a `given` / `expect` **section** key | one of the closed set that kind accepts | [E0714](./errors.md#e0714-test-section-unknown) |

The sections themselves are a vocabulary rather than names to resolve, one
closed set per kind and per clause:

| Test kind | `given` | `expect` |
|---|---|---|
| `reducer-test` | `slots`, `event`, `mocks` | `slots`, `effects`, `panic` |
| `tile-test` | `slots`, `in` | a tile expression — no sections |
| `property-test` | `slots`, `event` | none; the assertion is the `invariant` clause |
| `episode-test` | none; the loaded log is the given | `slots-equal`, `no-panics`, `no-errors` |

A key outside its kind's set is **E0714**, at the key's own position, with the
accepted set named and the nearest of them offered when one is close enough.
The section is what the lowering reads the test's setup out of, so a dropped
one does not weaken the test — it replaces it: `given = {slot: {count: 41}}`
never sets anything, and the reducer runs against the slot's declared default.

No name *inside* the dropped key is resolved, because it belongs to a section
that does not exist. What still reports there is what is wrong wherever it is
written: a wildcard in a `given` is **E0109** in any section, and survives
fixing the section name.

`given.event.type` names an event, whose vocabulary belongs to the trigger
grammar rather than to the expression layer. `target` is only a tile when that
event is a `ui.*` one: a reducer driven by a timer names the timer, and one
driven by an effect outcome has no name to give. Neither field reaches the
generated test — the payload is built from the event's *other* fields, and the
reducer the runner applies is the test's own target — so this rule is about
what the test says rather than what it does.

So `type` is read as `on=` reads it, not as an expression: `type: app.error` and
`type: tile.mount(Card)` are events there although `app` and `tile` are keywords
in an expression, and an event name under `ui`, `app`, `tile` or `route` that
the trigger grammar does not have is the parse error `on=` gives for it —
`type: ui.clik` is `Unknown ui event "clik"`, `type: app.strat` is
`Unknown app lifecycle event "app.strat"`. Under any other name but `timer`,
`<name>.<field>` is an effect's outcome, held to the trigger's vocabulary below.
It is written without the trigger's arguments, which say what the trigger is
aimed at and what it binds: a test aims a ui event or a timer with `target` and
binds nothing. So `type: ui.click(B)`, `type: persist.err($e, _)` and
`type: timer(1s)` are parse errors at the `(`, each naming the form to write:
`type: ui.click` with the tile as `target`, `type: persist.err`, `type: timer`.
The argument of a tile or route event is part of the event's name rather than an
aim, so `tile.mount(Card)` and `route.enter("/")` keep it, and a test may also
leave it out.

`null` and a wildcard are the expressions they are anywhere, and reported as
they are anywhere (E0235, E0109). Anything else names no event, and is a parse
error at its first token that lists the forms `type` takes: a name with nothing
under it (`type: click`, `type: persist`, `type: Click`, and the shorthand
`{type}`, whose value is the name `type`), a name under `timer`
(`type: timer.tick`), and whatever does not start with a name, such as
`type: (ui.clik)`, `type: "ui.click"` or `type: [x]`. Without this,
`type: app.error` could not be written, and `type: ui.clik` checked `ok`, as did
`type: (ui.clik)`.

An effect's outcome is one of the two event `type`s that name a definition:
`persist.err` names the effect `persist`, as the trigger `on=persist.err(…)`
does, whatever else of that name the program declares. So it is held to the
trigger's vocabulary: a declared or standard effect, and `ok` / `err`. An effect
that is neither declared nor standard is **E0104** at its name,
`Reference to undefined effect "<name>"`, and an outcome other than `ok` / `err`
is **E0108** there, naming the two the effect has. The other is the tile of
`tile.mount(Card)` / `tile.unmount(Card)`: a tile, as the trigger's is, and one
the program does not define is **E0105** at its name. A built-in tile is one of
those, since `on=tile.mount(text)` is refused too, though a ui event's `target`
may name one. Every other `type` — `ui.*`, a timer, `app.*`, `route.*` — names
no definition. Without the check, `type: presist.err` checked `ok`, and so did
the test left behind when `persist` was renamed.

Whatever `type` names, it is an event a reducer the test runs runs on. A
`reducer-test`'s target waits on one trigger, and a `type` naming another event
is **E0716** at `type`: `type: ui.click` for an `on=app.error` reducer,
`type: persist.ok` for `on=persist.err(…)`, `type: tile.mount(S)` for
`on=tile.mount(B)`. A `property-test`'s invariant may run several reducers, and
a `type` none of them runs on is **E0716** too; an invariant that runs none
holds the event to nothing. A tile or route event written without its argument
is that event for any tile or pattern.

`target` is held to the one reducer that runs on the event, the event `type`
names or, with `type` left out, the one the test runs. For a `ui.*` trigger it
is a tile: the one the trigger aims at, any tile for `on=ui.click(_)`, or one
that renders a handler for the event naming the reducer, as
`tile Plus = button(onClick=tap)` does for `on=ui.click(Sink)`, since a click
on `Plus` runs `tap`. Another tile is **E0716** at `target`, and a tile the
program does not have is **E0105**; the trigger's `#id` is not written in a
test. For a timer, `target` is the trigger's `name=`, so another name is
**E0716**, and so is any name for a trigger with no `name=`, which leaves the
timer nothing to be called. A `target` given to an event aimed at nothing, an
`app.*` one or an effect's outcome, is not read, and where several of the
reducers run on the event, `target` is held to none of them.

A `type` whose own names do not resolve, as an undefined effect or tile, is
reported for that alone. A `target` naming an
undefined tile is **E0105** and is not compared with the trigger, while `type`
still is: for `on=ui.click(B)`, `type: ui.hover, target: Nope` is **E0105** at
`Nope` and **E0716** at `type`. A test of a reducer the program does not have
is E0102 alone. Without the check, a test of an `app.error` reducer written
with `type: ui.click` passed, and went on passing after the trigger changed,
because neither field reaches the generated test.

A slot value a test writes is a value of the slot's declared type, in every
test kind (the multi-step `reducer-test` of [§8.5](#_8-5-effect-mock)
included) and in each section that writes one: a `given.slots` seed, an
`expect.slots` value, and an `episode-test`'s `slots-equal` record. It is
checked as the slot's own initializer is, under the same rules — an `Int`
flows into a `Float`, an empty `[]` or `{}` is the declared collection and
`None` the declared `Option`, and a `where` refinement is not evaluated — and a
value the type does not take is a type error at that position (**E0201**, or
E0213 / E0214 / E0215 / E0216 when a record's or variant's shape is wrong). A
seed of the wrong type runs the reducer from a state the app can never be in,
and an expectation of one asserts a state it can never reach: on
`slot count : Int`, `given.slots: {count: "5"}` makes `count + 1` the text
`"51"`, which `expect.slots: {count: "51"}` agrees with. A value whose type the
checker cannot decide, such as a record read by a computed key, is held to nothing, in a test
as in an initializer. In a
`reducer-test` `expect` ([§8.2.2](#_8-2-2-wildcards)), a `<slots.X>` stands for slot `X`'s
value, so it is held to that slot's type as a value of `X`'s declared type: on `slot count : Int` and
`slot label : Text`, `expect.slots: {count: <slots.label>}` is **E0201**.
`<any-id>` matches any value, so it is held to no type. The `route` slot is the
runtime's, of the standard
`Route`; a seed of it names only the fields it needs, an expected value of it
names every field, and a wildcard may stand for one of those fields but not for
the whole route ([§8.2.5](#_8-2-5-the-route-slot)).

The `$event` a test hands a reducer is checked the same way when the reducer's
trigger declares its type: an `app.error` reducer reads it as a `PanicInfo`,
and a `route.error(<pattern>)` reducer as a `RouteErrorInfo` ([Lifecycle
§7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)). That reducer is a
`reducer-test`'s target, or one a `property-test`'s invariant runs with
`run-reducer`. The payload is the `given.event` fields other than `type` and
`target`, or the value of its `el` field when it has one, which leaves the
fields beside `el` out of `$event` unchecked: `{el: {message: "x"}, mesage: 1}`
passes. Written as a record, the payload names only the fields the test needs:
each one holds a value of its field's type (**E0201**, or E0213 / E0214 / E0215
/ E0216 when a record's or variant's shape is wrong), and a name the type does
not have is **E0108**, as reading it in the reducer would be. An invariant that
runs reducers of both kinds holds a field to its type in each that declares it,
and reports **E0108** only where none does, so `pattern`, a `RouteErrorInfo`
field the `app.error` reducer never reads, is accepted. An `el` value written any
other way is a value of the whole type, and of `RouteErrorInfo` where reducers of
both kinds run, since every reducer reads the one value and a `RouteErrorInfo`
has every `PanicInfo` field. Without the check,
`given.event: {message: 5}` ran an `app.error` reducer that writes
`$event.message` into a `Text` slot, and left an `Int` there, and a misspelt
`mesage` reached the reducer as a field it never reads. A field the test leaves
out holds a blank value of its type, as a `route` seed's left-out fields hold
the empty route's: `message` and `location` are `""`, `episode-id` and `cause`
are `None`, `category` is `"unknown"`, and a `route.error(<pattern>)` reducer's
`pattern` is the one it names. So `given.event: {}`, or no `given.event` at all,
runs the reducer on a whole `PanicInfo`. Where an invariant runs reducers of
both kinds, each reads the fields the test leaves out as its own type's, and the
`app.error` reducer reads no `pattern`. Only `$event` is filled in: a live panic
hands the reducer no `$el`, and a reducer that reads one is **E0245**. A
field neither type declares, which an `el` value the checker cannot type can
still carry, fails the test rather than reaching the reducer.

A `ui.*` reducer's payload is the record [Standard Library
§2.3.12](./stdlib.md#_2-3-12-what-an-event-carries) gives the element the event
fires on, and a test's is held to it: on `ui.key(Field)`,
`{type: ui.key, target: Field, keyy: "Enter"}` is **E0108** and `key: 13` is
**E0201**. A field only some of the trigger's elements hand over may be written,
since the event may be one of theirs. Nothing is filled in here: the reducer
reads the fields the test writes and no others, so a test writes each one the
reducer reads. A payload is not checked where the trigger has no such record,
as `ui.click(_)` has none.
An `el` value written any other way than as a record is held to the fields it has. A `File` has no
literal, so a picked file is written as the record of its fields:
`files: [{name: "a.png", size: 3, type: "image/png"}]`. Where an invariant runs reducers whose
tiles hand over one field as different types, a value of that field is held to neither.

A reducer an effect's outcome triggers is handed the result by position, as a
delivered result is: `<effect>.ok($value, $input)` / `<effect>.err($error, $input)`
([Language §1.5.2](./language.md#_1-5-2-semantics)). A test writes those
positions as fields of `given.event`: `value` on `.ok`, `error` on `.err`, and
`key`, the input the effect was emitted with:
`given.event: {type: persist.err, error: "disk full"}` runs
`on=persist.err($e, _)` with `$e` holding `"disk full"`. Each holds a value of
the type its bind has ([Language
§1.6.5](./language.md#_1-6-5-positional-binding)): the result the type the
effect's `out=` gives it (`Text` on a storage `.err`), the input the type its
`in=` declares, and any value where the bind has no declared type. Any other
field, `el` included, is **E0108**, since nothing but the two positions reaches
the reducer.
A position the trigger binds must be written, as a mock's outcome carries its
value ([§8.5](#_8-5-effect-mock)): leaving it out is **E0214**, at the
`given.event` record or, when the test writes no event, at `given`. A position
the trigger binds as `_`, or does not bind, may be left out, and holds any value
when it is written. The same holds for a reducer a `property-test`'s invariant runs, and an `app.error` or `route.error` reducer it
runs as well reads none of the three fields, which do not fail the test there.
Where the invariant also runs a reducer whose `$event` has no declared type, and
none whose `$event` does, that reducer reads whatever field the test writes, so
a field the outcome does not have is not reported; `el` still is, since it
stands for the payload the outcome is read from. Without this, `$e` would be
undefined whatever the test wrote: a test of
`on=persist.err($e, _) do= status := "failed: " + $e` expecting
`"failed: disk full"` would fail with `"failed: "`, and one expecting
`"failed: "` would pass.

A slot is *readable* in a test body — the value is the one the slot holds — and
a `for-all` name is in scope in both `given` and `invariant`, with the type its
generator declares. In a program that declares no `fn run-reducer`
([Language §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)), `run-reducer(<reducer>)` takes a reducer name
rather than a value, and only a property-test invariant may call it
([§8.3](#_8-3-property-tests)): it lowers to a read of the trial's bindings, so
anywhere else the generated module dies before a single test reports.

In a `reducer-test`, a `tile-test` and each trial of a `property-test`, the harness
first resets the slot table —
every slot to its declared value and `route` to the empty route
([§8.2.5](#_8-2-5-the-route-slot)) — and then evaluates `given.slots` and
applies it. A slot the seed reads therefore holds its declared value, never what
the previous test left, and a seed that reads `route` reads the empty route even
in the run's first test. The rest of the test, `expect` and `invariant` included,
reads the table with the seed applied. A `run-reducer` answers a new state and
leaves that table as it was, so a slot an invariant reads is the seeded one before
the step and after it: `count + 1 == run-reducer(inc).slots.count` holds wherever
`run-reducer(inc).slots.count == count + 1` does.

Some positions are checked for *shape* rather than for names, because what the
lowering does with an unrecognised one is assert something else
([E0713](./errors.md#e0713-test-shape-invalid)): a `reducer-test` mock that is
not `ok(...)` / `err(...)` / `delay(...)` became a success mock, an
`expect.effects` that is not a list became the assertion that no effect was
emitted, an `expect.effects` entry that names no effect became the assertion
that an effect called `?` was emitted, which no reducer does, and a `given` /
`expect` / `mocks` (or a `given`'s `mocks` / `event`) that is not a record was
read as an empty one, so the setup, the assertion or the script it was written
for did not happen. The slot → value sections one level down — a `given`'s
`slots`, a `reducer-test` `expect`'s `slots` and an `episode-test` `expect`'s
`slots-equal` — are records the same way: one that is not seeded no slot, or
asserted none. `slots-equal` alone also takes the bare
name `from-log` (the log's own final values) in place of a record; it is a name
like any other at every other position.

The reference graph reads a test body the same way, section by section
([AI Editing §9.2](./ai-edit.md#_9-2-the-kumiki-cli)): each name resolved above
is a reference from the test, so `kumiki refs` lists the test under it, and
nothing under a key that names no section of the test's kind is one. A section
name is a section only at the top of the `given` or `expect` it belongs to —
under `slots`, `mocks` or `effects` is a slot like any other — and a `for-all`
name is the generated value wherever the test reads it, never the `fn` or slot
of the same name. `kumiki rename` rewrites each of these names where the test
wrote it: a call, an `expect.effects` entry, a `<slots.X>`, an event `target`,
the effect or tile of an event `type`, and a record key — a `slots` /
`slots-equal` key, a `mocks` key. A key written as its own value, `{count}`, is
one token for two names. When the value is the same slot, the rewrite renames
both. When it is something else — a `for-all` name, or a mock's script
(`{ignore}` for an effect named `ignore`) — `rename` refuses that name rather
than change the value along with the key.

Before any of this was resolved, a name in a test body was accepted whatever it
said, and the lowering dropped what it could not read: a slot key naming
nothing left the test running against the slot's default — **passing**, while
asserting something it had never set up. An undefined call inside an
`invariant` was worse, because the property runner catches the trial's
exception and renders it as a falsified invariant: the output accused the code
under test of a bug it did not have.

## 8.2 Reducer Tests

```kumiki fragment
test addTodo-basic =
    reducer-test addTodo
        given = {
            slots: {todos: {}, draft: "Hello"},
            event: {type: ui.submit, target: NewTodoForm}
        }
        expect = {
            slots: {todos: {<any-id>: {text: "Hello", done: false}}, draft: ""},
            effects: [persist(<slots.todos>)]
        }
```

### 8.2.1 Syntax

```
reducer-test ::= 'reducer-test' identifier
                 'given'  '=' '{' (reducer-given (',' reducer-given)*)? '}'
                 'expect' '=' '{' (reducer-outcome (',' reducer-outcome)*)? '}'

reducer-given ::= 'slots' ':' record-lit | 'event' ':' event-lit | 'mocks' ':' mock-map
reducer-outcome ::= 'slots' ':' record-lit | 'effects' ':' effect-list
                  | 'panic' ':' expr                ; beside the other two only under `mocks`

mock-map     ::= '{' (identifier ':' mock-outcome (',' identifier ':' mock-outcome)*)? '}'
mock-outcome ::= mock-result | 'delay' '(' expr ',' mock-result ')'
mock-result  ::= 'ok' '(' expr ')' | 'err' '(' expr ')'

event-lit  ::= '{' 'type' ':' event-type (',' kv)* '}'
event-type ::= 'ui' '.' ui-kind                  ; aimed with `target`
             | 'timer'                           ; named with `target`
             | identifier '.' ('ok' | 'err')     ; an effect's outcome
             | 'app' '.' identifier              ; one of lifecycle-event's app.* events
             | ('tile.mount' | 'tile.unmount') ('(' identifier ')')?
             | ('route.enter' | 'route.leave' | 'route.error') ('(' string ')')?
effect-list ::= '[' (effect-call (',' effect-call)*)? ']'
```

An `effects` entry names an effect the reducer is expected to have emitted, in emit order. Written bare (`persist`), it matches an emit of that effect whatever its arguments. Written as a call (`persist(<slots.todos>)`, `ping()`), it pins them, so it takes the arguments an `emit` of that effect takes: one, or none when the effect's `in=` is `Unit` ([E0213](./errors.md#e0213-call-arity-mismatch)), and that one is a value of the `in=` type ([E0201](./errors.md#e0201-type-mismatch)). A capitalised effect is named the same way (`Audit`, `Audit(1)`), as in any position that takes a name ([E0116](./errors.md#e0116-undef-call-undef-variant-undef-qualifier)), and its parentheses are read as written: `Audit()` is a call with no arguments, as `persist()` is, so on an effect that takes an argument it is [E0213](./errors.md#e0213-call-arity-mismatch). A name that is no effect is [E0104](./errors.md#e0104-undef-effect-init-not-effect-call) whatever its case (`nope`, `Some(1)`). An entry that names no effect — a literal (`5`, `"persist"`), a record, a list, an operator expression, a member read, an `if` — is [E0713](./errors.md#e0713-test-shape-invalid): no emit could match it, so the test would fail whatever the reducer did. A `null` entry is [E0235](./errors.md#e0235-null-value) and a wildcard written as the whole entry **E0109** ([§8.2.2](#_8-2-2-wildcards)), each alone. A failure on an entry's arguments prints both argument lists after `diff at:  effects[<i>].args`, as `[1] -> [2]`, because `expected:` and `actual:` print each effect by name only.

### 8.2.2 Wildcards

`<any-id>` means "any generated ID," and `<slots.todos>` means "a reference to the slot value after execution."

A wildcard is legal only inside a `reducer-test` `expect` (anywhere else is **E0109**). Matching is otherwise **exact**: records are compared by their full key set, with wildcards filling the holes a deterministic test cannot predict. As a **value**, `<any-id>` matches any present value (e.g. a freshly generated id) and `<slots.X>` matches slot `X`'s post-execution value. Wherever it is written — a value, a member, a key, an `expect.effects` argument — a `<slots.X>` is held to that place's type as a value of slot `X`'s declared type: `persist(<slots.draft>)` on an effect declared `in=List(Text)`, with `draft` a `Text`, is **E0201**, because no run could match it. `<any-id>` is held to no type. As a **map key**, each `<any-id>` pairs with exactly one otherwise-unmatched entry whose value matches the one written for it — an entry too few or too many is a failure. So `{<any-id>: "a", <any-id>: "b"}` asks for exactly two generated entries, one holding `"a"` and one holding `"b"`. The order they are written in decides nothing: where one could pair with several, a pairing that satisfies all of them is looked for, so `{<any-id>: <any-id>, <any-id>: "a"}` matches the same two entries. As a **member of a Set literal**, each `<any-id>` pairs with one otherwise-unmatched member, so `[<any-id>, <any-id>]` asks for exactly two generated members and `["a", <any-id>]` for `"a"` and one more. As a **map key** or a **member of a Set literal**, `<slots.X>` stands for slot `X`'s post-execution value just as it does as a value: `{<slots.pick>: 1}` asks for the entry keyed by that value and `["z", <slots.pick>]` for `"z"` and that value, as if the value had been written in its place. Like every member or key a literal writes, it asks for one of its own, distinct from the others: when `pick` holds `"z"`, `["z", <slots.pick>]` asks for two members under one key and fails, whichever order the two are written in, and so do two `<slots.X>` keys whose slots hold the same value. Each `<slots.X>` takes its key before any `<any-id>` pairs, so `[<any-id>, <slots.pick>]` asks for `pick`'s value and one more. A wildcard stands in for a whole member or key only: one nested inside a structured member or key (`[{id: <slots.pick>}]`) is **E0109**, because the member is keyed by its whole value and the wildcard inside it could never match. Anywhere in `expect`, a wildcard stands for a whole value the test compares — a slot's value, an `expect.effects` argument, or, inside either, a List or Tuple item, a record field, a map value, a variant payload, or a whole Set member or map key — and is never part of an expression: one that is an operand, a receiver, an argument of a call, or any part of an `if`, `let` or `match` (`{count: <slots.step> + 5}`, `{label: <slots.count>.show}`) is **E0109**, because the expression is handed the wildcard itself, not the value it stands for. Write the value out instead (`count: 8`, where `step` holds 3). A wildcard that stays stands for another slot's value (`last: Some(<slots.count>)`), since `count: <slots.count>` compares `count` with itself and checks nothing. Nor is a wildcard the expected `panic`, which is text the panic's message contains, or a whole `expect.effects` entry, which names an effect: both are **E0109** too. A wildcard that is **E0109** has no type, so it draws no type error of its own. Use a value wildcard to blank out other non-deterministic fields (e.g. `createdAt: <any-id>`) rather than relying on partial-record matching. Where a failing test prints the slots it expected (`expected:  slots=…`) or the value arrow (`diff at:  <path>  <expected> -> <actual>`), a wildcard on the expected side shows what it stood for: `<slots.X>` as slot `X`'s post-execution value, and `<any-id>` as `"<any-id>"`; where one literal has several as members or keys, they are numbered: `{"<any-id> 1": "a", "<any-id> 2": "b"}`.

Values compare as `==` compares them ([language §1.9.4](./language.md#_1-9-4-operator-types)), except that `NaN` is the same as `NaN`, however deep it sits: a test asks whether a slot holds a value, and `==` tells a value holding `NaN` apart from itself, so under it nothing would match such a slot, `<slots.X>` naming that slot included. On a slot `s` holding `{k: 0.0 / 0.0}`, both `<slots.s>` and `{k: 0.0 / 0.0}` match it, and `persist(<slots.s>)` matches the emit of `s`. A `tile-test`'s fields ([§8.4](#_8-4-tile-snapshot-tests)) and an `episode-test`'s `slots-equal` ([§8.6](#_8-6-episode-replay)) compare values the same way.

### 8.2.3 The batch rule applies here too

A reducer-test asserts what the *running app* would do, so a batch a refinement rejects leaves every slot at its `given` value and emits nothing ([batching](./runtime.md#a-batch-commits-all-or-nothing)). The rejection is reported on `console.error`, not through `expect` — the tier has no `errorIncludes` counterpart, so an `expect` block alone cannot distinguish "the batch was refused" from "the reducer did nothing".

### 8.2.4 Expecting a panic

```kumiki fragment
test addTodo-empty =
    reducer-test addTodo
        given = {slots: {todos: {}, draft: ""}, event: {type: ui.submit, target: NewTodoForm}}
        expect = {panic: "draft cannot be empty"}
```

A test that expects a panic passes when the reducer panics with a message that contains `expect.panic`, and fails at `diff at: (panic)` on another message or on no panic. `expect.panic` is a `Text`, a literal or any expression of that type (`"Index " + at.show`, with `at` an `Int` slot); a value of another type is **E0201** (`panic: 5` is `Expected Text but got Int`), since the runner would look for its text inside the message and `panic: 5` would pass on any message that holds a 5. The empty text is part of every message, so `panic: ""` is [E0718](./errors.md#e0718-test-expects-nothing), and an expression that evaluates to it fails the test at `(panic)`. Without `given.mocks` a panic is expected on its own: the test runs one reducer, and one that panics commits nothing, so `slots` or `effects` beside it is [E0717](./errors.md#e0717-test-expect-conflict). With `given.mocks` ([§8.5](#_8-5-effect-mock)) the other reducers of the loop leave a state, which the test can hold as well ([below](#the-state-a-panic-leaves)). A reducer that panics where its test expects state fails that test as an **unexpected panic**, with the panic's message where the state would be — here, the test above written with `expect = {slots: {todos: {}, draft: ""}}`:

```
FAIL  addTodo-empty
  expected: {"todos":{},"draft":""}
  actual:   panic: "draft cannot be empty"
  diff at:  (unexpected panic)
```

A test's `expect` is an expression too, and evaluating it can panic. `kumiki check` cannot rule that out, since an index past the end of a list panics only once it is read, so the runner reports it: the test fails at `diff at: (expect)`, with the expectation's panic where the outcome would be, whatever the reducer did. The reducer's own panic, expected or not, is not reported in its place, where it would read as the cause. Here, the test above written with `expect = {panic: ["draft cannot be empty"][1]}`:

```
FAIL  addTodo-empty
  expected: an expect that evaluates
  actual:   panic: "Index 1 is out of range for a List of length 1"
  diff at:  (expect)
```

It fails the same way with `given.mocks` ([§8.5](#_8-5-effect-mock)). A panic in a reducer-test's `given`, or in the `expect` of a tile-test ([§8.4](#_8-4-tile-snapshot-tests)) or an episode-test ([§8.6](#_8-6-episode-replay)), is still a throw in the test's body, reported on an `error:` line ([§8.7.1](#_8-7-1-output)).

#### The state a panic leaves {#the-state-a-panic-leaves}

Under `given.mocks`, `slots` and `effects` may stand beside `panic`:

```kumiki fragment
test save-fails =
    reducer-test save
        given  = {slots: {pending: false}, event: {type: ui.click, target: SaveBtn}, mocks: {persist: err("the disk is full")}}
        expect = {panic: "the disk is full", slots: {pending: true}, effects: []}
```

`save` sets `pending` and emits `persist`, and the reducer on `persist.err` panics. The panic takes back what its own reducer did and nothing else, as in a running app: the [`app.error`](./lifecycle.md#_7-2-3-the-app-error-reducer) reducers are told about it, then the effect's other reducers on that result run, and results still queued are delivered. What is compared is the state the loop ends at: the slots, and the emits without a mock. Both parts have to hold. When several reducers panic, `panic` is held to the first message. The panic is judged first, and a test that fails on it says so at `(panic)`; the state is then compared as an `expect` without `panic` compares it, so a slot it leaves out is not compared, and an `effects` it leaves out expects no emit. An `expect` with `panic` alone passes on the message, whatever was left. Without `mocks` the test runs the one reducer, and tells no `app.error` reducer.

### 8.2.5 The route slot

`route` is maintained by the runtime rather than declared by a program ([§3.2](./routing.md#_3-2-current-route-state)), so there is no `slot route` for `given.slots` to override — and the harness would otherwise build its slot table without one, leaving a reducer that reads `route.path` to panic on an absent slot.

The harness seeds it from the same empty route `mount` starts from, in every tier — `reducer-test` and its multi-step form, `tile-test`, `run-reducer` inside a `property-test`, and the `episode-test` / `kumiki replay` path. A test naming no route runs against that route (`{path: "/", pattern: "/", params: {}, query: {}, hash: None}`), so a reducer reading the current route is testable without ceremony:

```kumiki fragment
test route-defaults-to-empty =
    reducer-test noticed
        given  = {slots: {seen: ""}, event: {type: ui.click, target: Go}}
        expect = {slots: {seen: "/"}}
```

`given.slots` may name `route` to drive a reducer that branches on the current one. Here the harness does *more* than `mount`, as it does for a panic reducer's `$event` ([§8.1.1](#_8-1-1-the-names-a-test-body-writes)): a route named in part takes the empty route's values for the fields it leaves out, so an abbreviation cannot hand the reducer an undefined field.

```kumiki fragment
test route-seeded-in-part =
    reducer-test patterned
        given  = {slots: {at: "", route: {pattern: "/posts/:id", params: {"id": "7"}}},
                  event: {type: ui.click, target: Go}}
        expect = {slots: {at: "/posts/:id#7"}}
```

A `route.enter`, `route.leave` or `route.error` reducer also reads the route as [`$route`](./routing.md#_3-4-route-lifecycle), and in a test that is the route slot as seeded: the route `given.slots` names, completed as above, or the empty route when it names none. The live runtime hands such a reducer the route it enters, leaves or failed to render, which is the current route when the reducer runs, so `$route` and `route` read alike there too. This holds in a `reducer-test`, with or without `mocks`, and for `run-reducer` in a `property-test`, where a chained step reads the route the step before it carried on. Without it, `p := $route.pattern` in a `route.error` reducer would leave `undefined` in a `Text` slot, whatever route the test seeded. A reducer on any other trigger is handed no `$route` in a test, as in a running app, and a [prefetch](./routing.md#_3-8-prefetch) target on another trigger reads none either, since a test fires it on that trigger.

```kumiki fragment
test route-reducer-reads-the-seeded-route =
    reducer-test onItemError
        given  = {slots: {at: "", route: {path: "/items/7", pattern: "/items/:id"}}}
        expect = {slots: {at: "/items/7"}}
```

A field name outside the route's own — `path`, `pattern`, `params`, `query`, `hash` — is **E0108**, and a `route` that is not a record, a wildcard for the whole route included, is **E0201**. Without those, a typo would be dropped by the completion and the test would run against the empty route: green, and exercising the branch it was written to avoid. Each field a `route` record names, in a seed, an `expect.slots` or a `slots-equal`, is a value of that field's type in the standard `Route` ([§3.2](./routing.md#_3-2-current-route-state)), or a type error at that position as [§8.1.1](#_8-1-1-the-names-a-test-body-writes) describes — the slot holds the runtime's route, and a program cannot declare a `type Route` of its own ([E0231](./errors.md#e0231-reserved-type-name)). The completion fills only the fields left out, so `hash: "top"` (for `Some("top")`) or `params: {"id": 7}` would, without this check, reach the reducer as written: a route the app can never be on.

`expect.slots` names the slots it compares; a slot it leaves out is not compared, so the seeded route never has to be repeated — and may be asserted like any other slot when it is what the test is about. A named slot's value is still matched exactly ([§8.2.2](#_8-2-2-wildcards)), so an `expect` naming `route` spells the whole record: a `route` record in `expect.slots` or in a `slots-equal` that leaves out a field of the standard `Route` is **E0214**, one per field left out, at the record. Nothing completes an expectation, so a record naming only `path` could never equal the route a reducer leaves, and, without this check, the test would fail on every run while check says `ok`. In a `reducer-test`, a wildcard may stand for each field the test does not assert (`hash: <any-id>`).

## 8.3 Property Tests

```kumiki fragment
test toggle-is-involution =
    property-test
        for-all = {todoId: TodoId, todos: Map(TodoId, Todo)}
        given = {slots: {todos: todos}, event: {type: ui.click, target: TodoRow, el: {todoId: todoId}}}
        invariant = run-reducer(toggle).run-reducer(toggle).slots.todos == todos
```

### 8.3.1 Syntax

```
property-test ::= 'property-test'
                  'for-all'    '=' record-lit       ; variables to generate
                  'given'      '=' '{' (property-given (',' property-given)*)? '}'
                  'invariant'  '=' expr
                  ('count'     '=' int)?            ; number of trials, 1 or more (default 100)
                  ('shrink'    '=' bool)?           ; minimize on failure (default true)

property-given ::= 'slots' ':' record-lit | 'event' ':' event-lit
```

`count` is a whole number, 1 or more. A property that runs no case asserts nothing, and it must not report success any more than a scenario without `steps` may ([§8.10](#_8-10-the-three-layers-of-tooling-verification)), so `count = 0` is a parse error rather than a test that passes having checked nothing. Neither `0.5` nor `-3` is a number of cases either, and nor is `1.0`, which is a `Float` though it is read as 1 ([language.md](./language.md)); each is the same parse error, at the literal, as written: `property-test "<name>" count must be a whole number, 1 or more (got 0.5)`. The runner holds the `count` it is handed to the same rule, so a test definition that reaches it without the parser fails without running a case (`expected: count is a whole number, 1 or more`, `actual: count = 0`) rather than passing having checked nothing.

`run-reducer(name)` answers the state the reducer leaves, `{slots: {…}}`, and its `slots` are typed with the program's declared slots (plus the runtime's `route`). A read through it is checked like a read of the slot itself: `run-reducer(add).slots.tags.to-list` on a `Set(Int)` is a `List(Int)` whose keys read back as numbers ([Standard Library §2.2.2](./stdlib.md#_2-2-2-set-t)), and a slot name the program does not declare is [E0108](./errors.md#e0108-undef-member) rather than an `undefined` that fails the property as a counterexample.

Chained, `.run-reducer(name)` starts from its receiver, so the receiver has to be a whole state, of the type `run-reducer(name)` answers: a step before it (`run-reducer(add).run-reducer(remove)`), one a `let` binds or an `if` or `match` chooses, or a record that writes the whole table — exactly the declared slots and `route` — which the step then starts from in place of `given.slots`. That record's values are checked as a `given.slots` seed's are: a `Set` slot takes a list literal, and `route` names as many of its fields as the test needs, the runtime completing the rest from the empty route as it does a seed's. Any other receiver is [E0201](./errors.md#e0201-type-mismatch) where it is written — an `Int`, a `Text`, `{}`, the `slots` of a step, a record that leaves a slot out or names one the program does not declare, an `if` or `match` branch that is not a whole state, or a value whose type the checker cannot decide — because a step from it would read every slot the receiver does not hold at its declared default. A trial's starting slots are seeded in `given.slots`.

A trial whose `run-reducer` batch a refinement rejects **fails** ([batching](./runtime.md#a-batch-commits-all-or-nothing)). Its batch did not commit, so the step has no state to answer: an invariant read against the state it started from would hold about a step that never happened. Below, `inc` cannot take `count` past 3, and `run-reducer(inc).slots.count >= 0` would hold on the trial where `n` is 3 had the refused step answered the table it started from:

```kumiki snippet
slot count : Int where between(0, 3) = 0
reducer inc on=ui.click(IncBtn) do= count := count + 1
tile IncBtn = button(text="+1")

test inc-stays-in-range =
    property-test
        for-all   = {n: Int where between(0, 3)}
        given     = {slots: {count: n}, event: {type: ui.click, target: IncBtn}}
        invariant = run-reducer(inc).slots.count >= 0
```

The failure carries the counterexample — shrunk only through trials refused the same way ([§8.3.2](#_8-3-2-generators)) — and the rejection, which names the reducer and the write it was refused for:

```
FAIL  inc-stays-in-range (1 cases, 2ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 1/100): {"n":3} — reducer "inc" was rejected: slot "count" cannot hold 4 (between(0, 3))
  diff at:  (property)
```

A property therefore holds only over trials in which every `run-reducer` committed. To state what happens when a batch is refused, write a reducer-test, whose `expect` names the slots a refused batch leaves ([§8.2.3](#_8-2-3-the-batch-rule-applies-here-too)); to keep a property clear of the refusal, generate the inputs the reducer accepts (`n: Int where between(0, 2)`).

A trial that panics or throws **fails** too, whether the throw comes from a reducer `run-reducer` runs or from the invariant itself, such as `xs[0]` on an empty list. It is told apart from an invariant that is false. Shrinking keeps to trials that fail the same way: a trial that panicked shrinks only through trials that panic, one that threw only through trials that throw, and neither moves to a trial whose invariant is merely false ([§8.3.2](#_8-3-2-generators)). The counterexample line then ends with what the shrunk trial threw: `— panicked: <message>` for a panic, and `— threw: <message>` for any other throw, where a thrown value that is not an error is written as text. A false invariant adds nothing after the counterexample. Below, `inc` panics once `count` is past 5:

```kumiki snippet
slot count : Int = 0
reducer inc on=ui.click(IncBtn) do= if count > 5 then panic("count too big") else count := count + 1
tile IncBtn = button(text="+1")

test inc-panics =
    property-test
        for-all   = {n: Int where between(6, 50)}
        given     = {slots: {count: n}, event: {type: ui.click, target: IncBtn}}
        invariant = run-reducer(inc).slots.count == n + 1

test invariant-false =
    property-test
        for-all   = {n: Int where between(0, 5)}
        given     = {slots: {count: n}, event: {type: ui.click, target: IncBtn}}
        invariant = run-reducer(inc).slots.count == n + 2
```

```
FAIL  inc-panics (1 cases, 2ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 1/100): {"n":6} — panicked: count too big
  diff at:  (property)
FAIL  invariant-false (1 cases, 1ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 1/100): {"n":0}
  diff at:  (property)
```

### 8.3.2 Generators

Each type has an automatic generator:

| Type | Default generation |
|---|---|
| `Int` | -1000 ~ 1000 |
| `Float` | -1000.0 ~ 1000.0 |
| `Text` | 0~50 characters, ASCII |
| `Bytes` | 0~50 bytes, each 0~255 |
| `Bool` | true/false |
| `List(T)` | 0~10 elements |
| `Map(K, V)` | 0~10 elements |
| `Set(T)` | 0~10 elements |
| `Option(T)` | 50% None / 50% Some |
| `Result(T, E)` | 50% Ok / 50% Err |
| `Unit` | `()` |
| `Tuple(T1, …, Tn)` | each element by its own generator |
| `nominal T` | T's generator |
| `refinement T where p` | generate T constrained by p |
| record `{…}` | each field generated recursively |
| union | a random variant, payloads generated recursively |
| `G(A1, …, An)` | G's body, its parameters generated as the arguments |
| a recursive type | its body, to a bounded depth (below) |

Every `for-all` value is a value of its type, built in full — each element of a tuple and each field of a record by its own generator, under every refinement stacked on it (a `regex` aside, which the note below explains), so `p: Tuple(Text, Int where negative)` is always a pair whose second half is negative, and `n: Pos where between(-5, 5)` over `type Pos = Int where positive` is between 1 and 5. A type the generator cannot build is refused when the program is checked, at the `for-all` field that names it ([E0715](./errors.md#e0715-for-all-no-generator)) — one that holds, anywhere in it, a `File` or an `EffectId` (which only the platform or an `emit` makes), a recursive type with no finite value (`type Inf = {v: Int, next: Inf}`), a generic that nests a parameter deeper (`type Grow(T) = Stop | Deeper(Grow(List(T)))`, a new type at every step), or refinements no value passes (`Int where positive where negative`). A generic reached again under another argument, or one that swaps its parameters, is generated: each instantiation it reaches is a type of its own. No part of a trial's value is a stand-in.

A recursive type is generated to a bounded depth. For four steps into the type every choice is taken at random; past that, each takes the way that ends soonest — the variant or `Result` outcome that needs the fewest further steps, `None`, an empty collection. `type Tree = Leaf | Node(Int, Tree)` generates trees at most four `Node`s deep, `type Chain = {v: Int, next: Option(Chain)}` chains that end at `None`, and two types that hold each other end wherever either of them can. A recursive type ends this way whenever it has a finite value at all; one that has none is E0715's. A collection inside a recursive type holds at most 10 members at the top and half as many at each step in (5, 2, 1, then none), so a type that recurses through two collections at once stays small.

A refinement on the type narrows what is generated:

```kumiki snippet
test foo =
    property-test
        for-all = {x: Int where between(0, 100)}
        ...
```

> **Implementation note.** A refinement folds into its base generator as a bound rather than reject-sampling: `between(a, b)` constrains the numeric range, `nonempty` / `len-*` the string length, `positive` / `negative` the sign. `email` / `url` / `uuid` fold in as a **shape**: the generator builds an instance of the form, so a generated value passes the same check the runtime applies to a write ([Language §1.3.3](./language.md#_1-3-3-registered-refinement-predicates)) — a generator that ignored them would drive the property over states the app refuses to be in. `one-of` generates from the listed literals. Stacked refinements narrow each other: each bound is the tighter of the two, a `one-of` keeps only the listed values the other refinements pass, and a shape is built at a length the others allow. `regex` is the one predicate with no constraint to fold, because generating from an arbitrary pattern is a different problem from checking against one: a `for-all` over a `regex`-refined type generates unconstrained base values, so generate that variable from a `one-of` list of values that match the pattern, or write the case as a reducer-test. Generation is **seeded** (default: a hash of the test name), so a failing case reproduces exactly across runs.
>
> On failure the counterexample is **shrunk** (unless `shrink = false`) toward a minimal value that is still a value of its type, inside the domain its refinements give the generator, so the counterexample reported is one a trial could have been run on. A number moves toward 0, or toward the bound nearest it when the refinement leaves 0 out: `positive` → 1, `negative` → -1, `between(5, 10)` → 5, a `positive` `Float` → the smallest value its generator draws. A text moves toward its shortest allowed prefix: `""` unconstrained, one character under `nonempty`, four under `len-gt(3)`, and a `len-eq` text keeps its length. An `email` or `url` becomes a shorter value of the shape it was generated in, a word at a time, each word halved or cut by a letter, down to a letter per word (`q@k.example.com`, or `q@k.c` when a length refinement sits beside it) and never below its least length, so never `""`. A `url` beside a length refinement is generated in one of three shapes by its length (`https://h.example.com/p` from 22 characters, `https://h` from 9 to 21, `s://h` up to 8) and keeps that shape while it shrinks; a `uuid`, whose shape fixes its length, is reported as generated. A `Bytes` moves toward the empty `Bytes` through its own prefixes — at each step none of its bytes, its first half, or all but its last — and stops at a failing prefix that passes without its last byte; the bytes it keeps are the ones generated. A `one-of` value moves through the literals listed before it toward the first, never leaving the list — with one literal, it does not move. A value made of other values shrinks whole before part: a collection loses the members it can, `Some` becomes `None`, a value of a recursive type becomes one of the values of that type inside it, and a union value inside a recursive type becomes a variant with no payload the recursion ends at. Then each part that is left shrinks by its own type: a record's fields, a tuple's items, a list's elements, a map's values, the payload of a `Some`, a `Result` or a union variant. A record and a tuple keep every part, a `Result` keeps its outcome, and any other union value its variant. A set's elements, a map's keys and a `Bool` are reported as generated. Over `type Tree = Leaf | Node(Int, Tree)`, a property only `Leaf` holds for reports `Node(0, Leaf)`.
>
> Shrinking keeps the way the generated case failed. A case whose invariant is false moves only through cases whose invariant is false, in which every `run-reducer` committed; a refused case ([§8.3.1](#_8-3-1-syntax)) moves only through cases refused the same way — by the same reducer, for the same slots, by the same predicates — and is reported with the shrunk case's own rejection. A case that panics moves only through cases that panic, and one that throws anything else only through cases that throw. With `count : Int where between(0, 100)`, `run-reducer(dec).slots.count > 10` over `n: Int where between(0, 100)` fails both ways; a generated case where `dec` committed shrinks to `{"n":1}`, never to `{"n":0}`, where `dec` is refused.
>
> `run-reducer(name)` inside `invariant` applies a reducer to the current `{slots}` state using the `given` event and returns the next state: the whole slot table — the declared defaults and the seeded `route` ([§8.2.5](#_8-2-5-the-route-slot)), then `given.slots`, then the reducer's writes. A slot the trial neither seeds nor writes therefore reads its default, as it does in a reducer-test. Steps chain (`run-reducer(toggle).run-reducer(toggle).slots.todos`), each starting from the whole table the step before it answers. A step whose batch a refinement rejects answers no state: the trial fails with the rejection ([§8.3.1](#_8-3-1-syntax)).

## 8.4 Tile snapshot Tests

Compare a tile's structure against an expected value:

```kumiki fragment
test counter-display =
    tile-test App
        given = {slots: {count: 5}}
        expect = column(
                   heading("Count: 5"),
                   row(DecBtn, ResetBtn, IncBtn))
```

The snapshot is a deep structural comparison. Class names and styles are out of scope for comparison (only those explicitly specified).

What is compared is the expected node's `kind`, its `children` in order, and **every content field it carries**: the fields its builtin puts on the node — its `text`, an `image`'s `src`, a `link`'s `to`, an `input`'s `value`, a `check`'s checked state, a `select`'s `options` — and every other named argument it is written with, such as an `image`'s `alt`, a `button`'s `disabled` or `variant`, an `aria-*` label, a `data-*` attribute or an `id`. A field the expected node does not carry (an `input(value="x")` states no `placeholder`) is not compared, so a snapshot can assert one field of a tile that renders several. Each field compares as a `reducer-test` compares a value ([§8.2.2](#_8-2-2-wildcards)), `NaN` matching `NaN`.

Some things are never compared, whatever the expected node says:

- the `{…}` block: styles, classes and any other prop written there. `column(…) {pad: "sm"}` asserts no padding; to compare a prop, write it as a named argument. A value builtin's content is the exception: `{text: …}` on `label`, `link` and `editable`, `{src: …}` on `image` and `{name: …}` on `icon` are one argument with `text=`, `src=` and `name=` ([Language §1.7.1](./language.md#_1-7-1-syntax)), so `label() {text: "A"}` asserts `text: "A"` as `label(text="A")` does;
- handlers (`onClick=…`, and the reducers a `ui.*` subscription wires);
- the identity and wiring a node carries: its `key` (written as `{key: …}`, or implicit in a `for`), a control's `bind`, and a link's `prefetch`.

A builtin fills in some fields when their argument is left out, and the expected node carries those like any other field. So `check()` is an unchecked check, and `details(text("x"))` asserts an empty summary. To assert another value, write the argument:

| Builtin | Carried when the argument is left out |
|---|---|
| `text`, `heading`, `button`, `label`, `link`, `markdown`, `code`, `editable` | `text: ""` |
| `link` | `to: ""` |
| `image` | `src: ""` |
| `icon` | `name: ""` |
| `check`, `switch` | unchecked |
| `select` | `options: []` |
| `list` | `ordered: false` |
| `details` | `summary: ""` |
| `error` | `field: ""` |
| `modal`, `drawer`, `popover` | `open: true` |

Each `aria-*` attribute is a field of its own, however it was written (as `aria-label="…"`, in the `aria` map, or in the actual tile's `{…}` block): `button(text="x", aria-label="Close")` asserts the label and says nothing about an `aria-describedby` the tile also renders. Its path is `button.aria-label`. A `data-*` attribute is a field the same way, and both compare as the text the attribute holds, so `data-active=true` states `data-active="true"`. A `check`'s or `switch`'s checked state is reported as `value`, the argument that sets it.

A mismatch reports the field's path and the value arrow, as `image.src  "/a.png" -> "/b.png"`. The `expected:` and `actual:` lines print only the compared fields: each actual node shows the fields the expected node in its position states, so a placeholder or a `bind` that only the actual node carries is not printed.

A tile that panics as it renders fails its test as an **unexpected panic**, in the lines a reducer-test prints when its reducer panics ([§8.2.4](#_8-2-4-expecting-a-panic)), with the snapshot as what was expected:

```kumiki fragment
slot items : List(Int) = []
tile First = heading("First: " + items[0].show)

test first-shows =
    tile-test First
        given  = {slots: {items: []}}
        expect = heading("First: 1")
```

```
FAIL  first-shows
  expected: heading("First: 1")
  actual:   panic: "Index 0 is out of range for a List of length 0"
  diff at:  (unexpected panic)
```

A tile-test renders its target's body, so the target's own `error-boundary=` does not apply and its panic is still unexpected; a tile the body renders keeps its boundary, and its fallback is what is compared. A tile-test cannot expect the panic: its `expect` is a tile, with no section to write one in, so a panic is expected only in a reducer-test. Only a panic in the target's render is reported this way: the test's own `given` and `expect` are evaluated apart from the render, so a panic in one of them is a throw in the test's body, reported on an `error:` line ([§8.7.1](#_8-7-1-output)).

```
tile-test ::= 'tile-test' identifier
              'given'  '=' '{' (tile-given (',' tile-given)*)? '}'
              'expect' '=' tile-expr

tile-given ::= 'slots' ':' record-lit | 'in' ':' expr
```

`given.in` is the target's argument, and the target is a tile the program defines — a built-in cannot be one, because the generated test reaches its target through `App._tilesById`, which holds the user tiles alone ([E0105](./errors.md#e0105-undef-tile)). A `tile-test` applies that target the way a tile body does — `App._tilesById["<T>"]` called with `given.in` — so a target that declares `in=` needs one, a target that declares none must not be given one, and the value is compared with the declared type either way:

```kumiki fragment
tile Greeting in=Text = heading("Hi, " + $1)

test greeting-renders-input =
    tile-test Greeting
        given  = {slots: {}, in: "Ada"}
        expect = heading("Hi, Ada")
```

A disagreement in the count is [E0213](./errors.md#e0213-call-arity-mismatch) — the same code, and the same sentence, a tile called with the wrong number of arguments gets, because this is one such call — and a value the declared type does not accept is [E0201](./errors.md#e0201-type-mismatch), at the value's own position, as it is at any other call site.

Without them, a `tile-test` omitting the `in` its target declares applied the tile to `undefined`, and the first read of it threw a bare `TypeError` with no test name, no position and no code; nothing catches that, so the rest of the file's tests lost their results with it. An `in` given to a target declaring none was dropped, so the snapshot compared against a render that never saw it. A *mistyped* one was quieter still and is why the count alone was not enough: `show` renders it as the empty string, exactly as it renders an absent one, so the snapshot compared against something indistinguishable from an empty label and passed — asserting a shape no tile call can produce.

## 8.5 Effect mock

Replace an effect's return value:

```kumiki fragment
test loadUser-success =
    reducer-test fetchUser-flow
        given = {
            slots: {users: {}},
            event: {type: ui.click, target: LoadBtn, el: {userId: "u1"}},
            mocks: {
                loadUser: ok({id: "u1", name: "Alice", email: "a@x.com"})
            }
        }
        expect = {
            slots: {users: {"u1": Loaded({id: "u1", name: "Alice", email: "a@x.com"})}},
            effects: []
        }
```

With `mocks: {effect-name: ok(value) | err(error) | delay(ms, ok(value))}`, you can replace the result of any effect, a [standard effect](./stdlib.md#_2-6-standard-effects) (`toast`, `log`, `navigate`, …) included. Those answer `Unit`, so `mocks: {toast: ok(())}` runs the `toast.ok` reducers, and fail with `{message: Text}`, so `mocks: {toast: err({message: "no banner"})}` runs the `toast.err` ones.

An outcome carries one payload, so `ok(...)` and `err(...)` take exactly one argument: on a `Unit` half that is `()`, written `ok(())`, not `ok()` as an emit of an `in=Unit` effect is. `delay(...)` takes exactly the milliseconds and one outcome. Any other count is [E0213](./errors.md#e0213-call-arity-mismatch) at that call, `Mock "<form>" for "<effect>" expects <n> argument(s) but got <m>`. Without the check, an extra argument would be dropped without a word, and a missing payload would reach the `.ok` / `.err` reducer as `null`: `err()` would deliver the text `"null"` on a `storage.*`, `session.*` or `indexed.*` effect, which fails with `Text`, and `null` itself on any other. A `Unit` half's `()` is `null` too, so there the check keeps `ok(())` its one spelling. When a call's count is wrong, the names in every argument are still resolved, and an outcome past a `delay`'s count is read as an outcome, not as a call; a payload is held to the effect's `out=` half only when its own call's count is right. An `episode-test`'s `ok(...)` / `err(...)` ([§8.6](#_8-6-episode-replay)) follows the same rule. A `delay`'s milliseconds are a count, and are held to `Int` on the same condition, when the `delay`'s own count is right: `delay("2s", ok(()))` is [E0201](./errors.md#e0201-type-mismatch) at `"2s"`, as `true` or `1.5` there is. Time is virtual in a test (below), so any `Int` passes, `0` and a negative one included, and so does a `Duration` such as `Duration.s(2)`, which is a count of milliseconds too ([stdlib §2.2.9](./stdlib.md#_2-2-9-duration)).

The runner dispatches the triggering event, then drives the emit → result → reducer loop headlessly: an emitted effect **with** a `mocks` entry is delivered to its `.ok` / `.err` reducer (the mock's `value` arrives as the reducer's first bind, and the input of the emit that result answers as its second, as on a mount; a mocked `err` whose `status` `app.http` routes — `on-401` / `on-403` / `on-5xx`, [Authentication](./http.md#_6-3-authentication) — also reaches the reducer it names when its effect is declared to fail with an `HttpError`, after the effect's own `.err` reducers and with the same binds, once, so not again when it is one of them, and its emits join the loop), and the loop continues until quiescent. An emitted effect **without** a mock is *residual* — recorded and asserted via `expect.effects`, with no result delivered (so a mocked effect is "consumed" and does not appear in `expect.effects`, which is why `loadUser` above leaves `effects: []`). `delay(ms, …)` resolves immediately — time is virtualized (no real wait), results process in emit order. A mock's key must name an effect, declared or standard (else **E0104**), and a mocked `err` that neither an `.err` reducer nor such a status reducer consumes fails the test (the [Standard Capabilities](./stdlib.md#_2-5-standard-capabilities) no-silent-failure contract), rather than passing silently.

The loop runs at most 10000 reducers, the reducer under test and any `app.error` reducers it tells about a panic included. A loop that has another to run then — an `.ok` reducer that emits its own effect again, under a mock that answers it every time — would never become quiescent, so it is stopped there and **fails** the test whatever its `expect` names, rather than having the slots it stopped at judged as if it had ended. `actual` names the reducer the loop would have run next:

```
FAIL  save-loop (Nms)
  expected: the effect chain ended
  actual:   effect chain still running after 10000 reducers — stopped, "saved" not run
  diff at:  (effect chain cut)
```

`kumiki replay` and an `episode-test` stop a replayed chain at the same count ([§8.6](#_8-6-episode-replay)).

A mock takes the place of the effect's result, so it is read as that result would be. In a `.kumiki` test the checker sees the payload first and holds it to the effect's `out=` half ([§8.1.1](#_8-1-1-the-names-a-test-body-writes)): a `storage.*` / `session.*` / `indexed.*` effect fails with `Text`, so `err({message: "blocked"})` on one is **E0201** and the test writes `err("blocked")`. A value no checker sees — a [`kumiki replay --mock`](./runtime.md#_10-5-3-replay) JSON payload, or a recorded `effect-end` replayed by `from-log` ([§8.6](#_8-6-episode-replay)) — is read on such an effect the way the effect reads a provider's err value ([Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)), exactly as a scenario's effect script is ([§8.10](#_8-10-the-three-layers-of-tooling-verification)): a `Text` as written, a record with a `Text` `message` as that field (`{"message": "blocked"}` is `"blocked"`), anything else as its JSON text. A `Text` slot therefore cannot hold, under a mock, what the app could never put there. An `err` on any other capability (an `HttpError`, a custom capability's own `E`) reaches `.err` as written.

## 8.6 Episode replay

Replay an episode log recorded in production and verify the result:

```kumiki fragment
test bug-2026-05-21 =
    episode-test
        load    = "fixtures/episode-2026-05-21.log"
        mocks   = {
            loadUser: from-log,        # return the result recorded in the log as-is
            persist:  ignore
        }
        expect  = {
            slots-equal: from-log,     # final slots match the log's record
            no-panics: true
        }
```

```
episode-test ::= 'episode-test'
                 'load'   '=' string
                 'mocks'  '=' '{' (identifier ':' mock-policy (',' identifier ':' mock-policy)*)? '}'
                 'expect' '=' '{' (episode-expect (',' episode-expect)*)? '}'

mock-policy    ::= 'from-log' | 'ignore' | 'ok' '(' expr ')' | 'err' '(' expr ')'
episode-expect ::= 'slots-equal' ':' (record-lit | 'from-log')
                 | 'no-panics' ':' 'true'
                 | 'no-errors' ':' 'true'
```

`slots-equal: from-log` compares the final slots with the values the log recorded: for each slot, the `after` of the last `slot-diffs` entry that names it, in the order the log lists the episodes. A record names the slots to compare and their expected values instead. A `volatile` slot is not written to the log ([Store Layer Syntax](./language.md#_1-4-1-syntax)), so `from-log` leaves it out, even where an older log recorded a write to it; every other slot is expected at the last value the log recorded for it, or at its initial value when the log never wrote it. A record compares every slot it names, `volatile` or not. Either way each slot compares as a `reducer-test` compares a value ([§8.2.2](#_8-2-2-wildcards)), `NaN` matching `NaN`, so a slot no episode writes matches its initial value whatever it holds.

The log's episodes replay in the order the log lists them, which is the order their triggers began, and each runs whole, as `kumiki replay` runs them ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)). So an effect result the run received after a later trigger reaches its `.ok` / `.err` reducers ahead of that trigger in the replay, and a slot those reducers compute from what the trigger wrote can end differently from the log's record, which fails the test. A slot those reducers and the later trigger both write does not: in the log the trigger's diff comes after the reducers', so `from-log` expects the trigger's value, the replay ends on it too, and the test passes, though the run ended on the reducers' value.

A slot a bound control wrote is recorded on the `bind` step of that write ([runtime.md §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)), and `from-log` reads its value from that step's `slot-diffs` as it reads a reducer's from a `reducer` step's. So a log that ends with typing no reducer follows expects the field's slot at what was typed, and the replay, which makes the write again, ends there.

A slot an `app.error` reducer wrote is compared like any other. Replay tells the `app.error` reducers about a replayed reducer's panic and an emit replay refuses, as the run told them ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)), so a program that keeps its failures in a slot replays to the value the run recorded. Telling `app.error` does not handle a panic, so `no-panics: true` still fails on it.

`no-panics: true` fails the test when a replayed reducer panics or replay refuses an emit ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)), and `no-errors: true` when an effect's `err` reaches no `.err` reducer ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)). Leave a key out to allow what it forbids: `true` is the only value either takes, and `false` or any other `Bool` is [E0718](./errors.md#e0718-test-expects-nothing). An `expect` that is `{}`, or whose one key is `slots-equal: {}`, compares nothing, and [W0221](./errors.md#w0221-test-verifies-nothing-warning) says so. The runner first checks that the log holds an episode, that every episode in it was replayed, that the log carries the result of every `.ok` / `.err` entry reducer, that it carries the result of every `app.init` emit of a bootstrap and replay handed each that reaches a reducer to one, that every emit a `from-log` mock answered found a recorded result ([Use Cases](#_8-6-2-use-cases)) and that replay ran every effect chain to its end (below), then judges these two in that order, both ahead of `slots-equal`, and reports the first that fails. A reducer that panicked writes nothing and emits nothing, and a dropped `err` runs no reducer, so the slots either would have reached keep their old values: compared first, a slot diff would report that symptom in place of its cause.

```
FAIL  bug-2026-05-21
  expected: no panics
  actual:   ep_0001: Cannot read properties of undefined (reading 'id')
  diff at:  panics
```

When neither fails, a slot that diverges is reported at that slot, with its expected and actual values ([§8.7.1](#_8-7-1-output)).

An episode whose effect chain replay stopped after 10000 reducers ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)) **fails** an `episode-test` whatever its `expect` names, after the check that every emit a `from-log` mock answered found a recorded result and ahead of every `expect`: its slots are where the chain was stopped, not where it would have ended, so a slot diff would report the symptom. The report names each such episode as `kumiki replay` does:

```
FAIL  replay-save-loop (Nms)
  expected: every effect chain ended
  actual:   ep_0001: effect chain still running after 10000 reducers — stopped, "saved" not run
  diff at:  episodes
```

### 8.6.1 The Format of the episode log

→ Detailed in [Runtime](./runtime.md).

### 8.6.2 Use Cases

- Turn an episode log attached to a bug report into a fixture and make it a regression test
- Confirm that the same input produces the same result even after changing a model / algorithm
- Verify that an old log can be migrated when the schema changes

A log keeps the names the program had when it was recorded. An `episode-test` **fails** for an episode whose entry reducer — its first `reducer` step, or a `panic` step that names one — is not in the program, whatever its `expect` names, and the report names the episode and the reducer:

```
FAIL  replay-renamed (Nms)
  expected: every episode replayed
  actual:   ep_01M42Z…: no reducer named "inc"
  diff at:  episodes
```

Replay has nothing to run such an episode with ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)), and an episode that is not replayed raises no panic and no error, so `no-panics` / `no-errors` alone would hold over it on the very rename that stopped it testing anything. Record the log again, or give the reducer the name the log has. An entry `reducer` step with no `name` fails it the same way, with `reducer step <n> has no name`, and so does a `bind` step naming a slot the program no longer declares (`no slot named "<name>"`), one with no `slot`, and one that shares its episode with a `reducer` step. An `ssr.hydrate` bootstrap with no entry reducer at all is one in which no reducer ran, and replays as any bootstrap does; an episode a bound control's write recorded replays that write; any other episode without one fails it with `no reducer step`. runtime.md §10.5.3 says why.

A log with no episodes at all — an empty file, one of only blank lines, or `[]` — **fails** an `episode-test` the same way, whatever its `expect` names, and ahead of every check it makes:

```
FAIL  replay-empty-log (Nms)
  expected: at least one episode in the log
  actual:   the log holds no episodes, so nothing was replayed
  diff at:  load
```

Replaying nothing leaves every slot at its initial value, which is what `slots-equal: from-log` expects of a log that wrote none, and raises no panic and no error, so `from-log`, `no-panics` and `no-errors` would all hold over a fixture that a failed re-record emptied. Record the log again.

An `.ok` / `.err` entry reducer of an episode whose trigger carries no payload — an `ssr.hydrate` bootstrap, or an episode a hand edit left without its payload — runs on the last `effect-end` of its effect and outcome recorded before it ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)). When the log does not carry that step, as when it was trimmed, the `episode-test` **fails** too, after the episodes that were not replayed and ahead of every `expect`, and the report names the episode and the reducer:

```
FAIL  bootstrap-without-its-result (Nms)
  expected: a recorded result for every entry reducer
  actual:   ep_0001: no recorded result for loaded
  diff at:  episodes
```

Replay runs that reducer with no `$1` ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)), so the slots it writes and any panic it raises come from the missing value, not from the program: `no-panics` / `no-errors` would hold over it, or `no-panics` would name a panic the program does not raise, and `slots-equal` would name the slot that ended wrong rather than the result the reducer never had. Record the log again.

A reducer `app.http` names for a status that the run ran on a failure the program no longer routes to it — the failure of an effect whose `out=` no longer fails with an `HttpError`, or one an older runtime, which routed every failure by its status, handed it — **fails** the `episode-test` too, next, ahead of every `expect`, and the report names the episode, the effect and the reducer ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)):

```
FAIL  status-handler-on-a-result-no-longer-routed (Nms)
  expected: every recorded result routed as it was recorded
  actual:   ep_0001: recorded result of track is no longer routed to signedOut
  diff at:  episodes
```

Within an episode, replay does not run the reducer on that failure, as the program would not now, so `slots-equal: from-log` would name a slot the recorded run of it wrote rather than the routing that changed. A bootstrap it entered on that failure replays from it all the same, so every `expect` would judge a run the program no longer makes. Record the log again with the program as it is now.

An `ssr.hydrate` bootstrap's `app.init` results are checked the same way, after the entry reducer's and ahead of every `expect` ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)). An `app.init` emit whose result the log lacks **fails** the `episode-test`, and so does a result replay handed to no reducer because it ran the bootstrap from its entry reducer alone, the log not showing that reducer's result among the `app.init` results. The report names the episode and the effect, or the result as `<effect>.<outcome>`:

```
FAIL  bootstrap-without-an-init-result (Nms)
  expected: a recorded result for every app.init emit
  actual:   ep_0001: no recorded result for app.init loadUser
  diff at:  episodes

FAIL  bootstrap-trimmed-of-its-entry-result (Nms)
  expected: every app.init result replayed
  actual:   ep_0001: loadUser.ok not replayed
  diff at:  episodes
```

The copy of a bootstrap a page was served, `"withheld": true` ([runtime.md §10.5.1.1](./runtime.md#_10-5-1-1-bootstrap-episode-ssr-hydration)), holds none of its effects' values, so replay makes the writes it recorded and runs no reducer. A test over the log of a hydrated page judges the episodes after it from there, and fails `no-panics` or `no-errors` on what the copy says failed on the server. A log that holds nothing else **fails** the `episode-test`:

```
FAIL  a-page's-bootstrap-alone (Nms)
  expected: at least one episode replayed
  actual:   ep_0001: the copy of a bootstrap a page is served, which holds no effect's value to replay on
  diff at:  episodes
```

To test the chain itself, record the episode `renderToString` hands its `onEpisode`.

Either way the reducers that result reached did not run: `no-panics` / `no-errors` would hold over it, and `slots-equal` would name a slot they left unwritten. Record the log again.

A `from-log` mock that finds nothing recorded left for an emit — the log lost the effect's `effect-end` or `effect-cancel` steps, or the program now emits the effect more often than the run did, or with an input the run did not — **fails** an `episode-test` too, after the checks above and ahead of every `expect`, and the report names the episode and the effect once for each such emit:

```
FAIL  from-log-with-nothing-recorded (Nms)
  expected: a recorded result for every emit a from-log mock answers
  actual:   ep_0001: no recorded result left for save
  diff at:  mocks
```

The emit gets no result, as under `ignore`, so the `.ok` / `.err` reducers the recorded run went on to run do not run in the replay ([runtime.md §10.5.3](./runtime.md#_10-5-3-replay)): `no-panics` / `no-errors` would hold over the lost result, and `slots-equal` would name a slot those reducers left unwritten. An emit the run cancelled, or its policy dropped, has nothing missing and fails nothing: the `effect-cancel` the run recorded answers one it released before it had a result, such as a `debounce` timer a newer emit replaced or a launch disposing the app cancelled, and under `throttle` and `once` one the policy dropped is answered by nothing, as the run recorded nothing for it. Record the log again with the program as it is now, or mock the effect `ignore` where dropping every result it has is what the test means.

## 8.7 The Runner

```bash
kumiki test app.kumiki               # run all tests
kumiki test app.kumiki addsOne       # the test of that name
kumiki test app.kumiki 'adds*'       # those whose names start with it
kumiki test app.kumiki --watch       # re-run on change
kumiki test app.kumiki --coverage    # coverage (per reducer/effect/tile)
```

Every run reports the `test` definitions of the file it was given and nothing else — a `--watch` re-run and each call of the MCP `kumiki_test` too, though both load one program after another in a single process. `--watch` runs them again after each save of the program, one that replaces the file by another as `kumiki replace` and many editors do included, and once for a save however many times it touches the file. A run that fails, as on a file that is missing or does not compile, does not end the watch. A file with no `test` reports none. Without a filter, `kumiki test` prints `no tests found` and `kumiki_test` returns an empty `results`. With a filter, `kumiki test` prints `no tests match "<filter>"` on stderr and exits 1, and `kumiki_test` returns the empty `results` with `isError`.

With `--coverage`, the report ends with how many of the program's reducers, effects and tiles its tests exercise, naming the ones they do not. A reducer counts when a reducer-test targets it, when a property-test's `invariant` runs it through `runReducer`, or when a test mocks an effect with the outcome the reducer is declared on; a `from-log` mock answers with both. A mocked failure of an effect declared, through any alias, to fail with an `HttpError` also counts the reducer `app.http` names for its status ([Authentication](./http.md#_6-3-authentication)), as a run routes it: `on-401`'s for 401, `on-403`'s for 403, and `on-5xx`'s for 500 and above. For an `err` mock whose record literal spells `status`, that is the one for the status it spells; for any other `err` mock, or a `from-log` mock, it is every one `app.http` names. A failure of any other effect counts none of them, even when its value carries a `status`. An effect counts when a test mocks it or a counted reducer emits it, and a tile when a tile-test targets it.

### 8.7.1 Output

```
PASS  addTodo-basic        (1ms)
PASS  toggle-is-involution (100 cases, 23ms)
FAIL  counter-display
  expected: column(heading("Count: 5"), row(...))
  actual:   column(heading("Count: 0"), row(...))
  diff at:  [0].text  "Count: 5" -> "Count: 0"
```

A value in a report — the `expected` and `actual` lines of a reducer-test or an `episode-test`, a property-test's counterexample, each side of the value arrow, both values of a scenario's `state` failure line ([§8.10](#_8-10-the-three-layers-of-tooling-verification)) and the `final state` line `kumiki_run_scenario` returns — is written as its JSON, so a `Text` keeps its quotes and `"5"` reads apart from `5`. JSON has no form for two kinds of value, and those are written as `.show` writes them ([Standard Library §2.2.7](./stdlib.md#_2-2-7-int-float)): a `Bytes` is its base64 text, in quotes ([§2.2.10](./stdlib.md#_2-2-10-bytes)), and a `Float` that is not finite is `NaN`, `Infinity` or `-Infinity`. A reducer-test that expects `Bytes.from-bytes([168])` where the reducer wrote `Bytes.from-bytes([1, 2])` reports `diff at:  slots.blob  "qA==" -> "AQI="`, and one that expects `1.0 / 0.0` where the reducer wrote `-1.0 / 0.0` reports `Infinity -> -Infinity`. A scenario's `state` expects a `Bytes` in that same form. `"blob": "AQI="` matches a slot holding `Bytes.from-bytes([1, 2])`, and `"blob": "qA=="` fails with `state blob: expected "qA==", got "AQI="`. An object of the bytes at its indexes, `{"0": 1, "1": 2}`, matches it too. A negative zero is `0`, as `.show` writes it.

A test whose body throws is a `FAIL` of that test alone, with what it threw on an `error:` line under it; the file's other tests still run and report. A panic is shown by its message, or as `KumikiPanic` when it has none. Anything else keeps its kind — `TypeError: …` — since it points at the compiler or the runtime rather than at the program, and a thrown value that is not an error is shown as JSON. A panic in the reducer or the tile under test is not such a throw: it is the test's outcome, expected or unexpected ([§8.2.4](#_8-2-4-expecting-a-panic), [§8.4](#_8-4-tile-snapshot-tests)). Nor is a panic in a reducer-test's `expect`, which fails that test at `diff at: (expect)` ([§8.2.4](#_8-2-4-expecting-a-panic)).

A file that does not compile runs no test. The runner names the file by its resolved (absolute) path and prints each diagnostic as `kumiki check` does, warnings before errors — `<severity> <code> <kind> at <line>:<col>: <message>` — adding the `test` a diagnostic sits inside:

```
compile failed (/path/to/app.kumiki):
error E0713 test-shape-invalid at 8:26: `given.slots` must be a record, `{<slot>: …}` (in test "starts-at-41")
```

A file that compiles with warnings runs its tests: each warning is printed to stderr in that same form, ahead of the report, and changes neither the report nor the exit code.

### 8.7.2 Fixing from a failing test

`kumiki fix <file> --auto-patch <test-name>` runs the named test and **proposes a patch** from the failure; add `--apply` to write it once it is known to make the test pass without breaking another. It repairs only what it can prove deterministically:

- If the file does not compile, the test can't run — it reuses the [`fix`](./ai-edit.md) typecheck repairs (did-you-mean name fixes, a capability missing from `app.caps`) so the test can run. **Through the same regression gate**: the composed source is re-parsed and re-typechecked, and the write is rolled back unless it resolves a reported diagnostic and introduces none — or does not parse at all, which is reported as what it is rather than as a pointless repair. A repair refused this way leaves the file byte-identical and says so — it is not "no patch available", and the diagnostics it then reports are the file's own, never the ones the refused patch would have added. The count it reports for a write is the number of patches that changed the source; a dry run reports what it proposes. When one of those repairs renames a section of the named test ([E0714](./errors.md#e0714-test-section-unknown)), the test then runs with that section for the first time. If it fails, its result is reported and the program is left as it is, since what the test expects may have been written for a run without the section: check it, and run the command again for a repair.
- If a tile-test or reducer-test fails on a scalar leaf, it looks for the one source literal the actual value came from, outside every `test` body — preferring the tested definition, then what it references — and proposes replacing it with the expected value:
  - a **string, number or boolean leaf** whose actual value is written as a *unique* literal (the [Output](#_8-7-1-output) snapshot case, and a constant such as `fn step() -> Int = 1`). A candidate is a **whole token**: the `1` inside `Btn1`, inside `10`, inside a string or inside a comment is never one;
  - a **string leaf** whose actual and expected values differ in one middle stretch that a single string literal contains, which is rewritten in place;
  - a **numeric slot** written by exactly one reducer, in the shape `slot := slot + N`, `- N` or `* N`, whose operand is solved from the two values.
- `--apply` writes that patch **through a gate**: the patched source is re-parsed, re-typechecked and tested before anything reaches disk, and the write happens only if it compiles, the named test passes, and every test that passed before still passes. A patch refused this way is not written — the file stays as the compile repair above left it, byte-identical to before the call when there was none — and the refusal says why: it does not parse, it introduces a diagnostic (listed), the test runner throws on it, the named test does not run, the named test still fails, or it would make a test that passed before fail or stop running (named, each with how it now fails). A refusal is reported as such, never as an applied fix and never as a raw compile error. A dry run (no `--apply`) proposes the patch without running the gate.

Every other divergence (wrong operators, effect-list mismatches, a value no single literal accounts for) is reported as a diff rather than guessed.

A **warning is not a compile error** here. A file whose only diagnostic is a `W02xx` compiles, so the test runs and the behavioural repair is proposed with the warning listed under it.

## 8.8 Integration Tests (browser-driven)

E2E is implemented outside the runtime. Use existing tools such as Playwright / Cypress. From the Kumiki side:

- A **`test-id` prop** can be attached to every tile, and becomes the **`data-kumiki-test`** attribute
- The **`data-kumiki-tile`** attribute is automatically applied by the runtime, naming the kind
- **`window.__kumikiApp.live`** is the app's slot map — the state oracle the scenario and browser tiers read

```javascript
// Playwright example
await page.locator('[data-kumiki-test=add-btn]').click()
const todos = await page.evaluate(() => window.__kumikiApp.live.todos)
expect(Object.keys(todos)).toHaveLength(1)
```

`__kumikiApp` is the compiled module's own export of its `AppShape`; `live` is the slot map behind it. It is the same object the runtime renders from, not a copy taken for testing — reading it is safe, writing it is not.

## 8.9 Design Decision Record

| Decision | Rationale |
|---|---|
| Write tests within the language | A separate language increases what the AI must learn |
| Input/output comparison suffices since reducers are pure | No mock needed, deterministic |
| Make property tests first-class | Verify reducer invariants structurally |
| Make episode replay first-class | Production bugs can be turned into tests automatically |
| E2E is an external tool | Out of Kumiki's scope; respect existing tools |

## 8.10 The Three Layers of Tooling Verification

Separate from the `test` definitions above (in-language tests), the toolchain provides staged verification. Each layer catches what the previous layer cannot. The important point is that **`check`/`build` passing is not proof of "working."**

| Layer | Command | What it catches | What it doesn't catch |
|---|---|---|---|
| 1. Compile | `kumiki check` / `kumiki build` | syntax, types, reference resolution, codegen | runtime behavior |
| 2. Runtime smoke | `kumiki smoke` | mount exceptions, empty rendering, unhandled rejection (mounts to a headless DOM and operates all button/input/select) | correctness of results |
| 3. Behavior assertions | `test` definitions / example-specific tests | "whether the result is correct" (e.g., non-exception bugs such as a select always ending up at the last option) | — |

### smoke (layer 2)

`kumiki smoke <file>` mounts a compiled app to a headless DOM (happy-dom), fires events at all operable elements after the initial render, and at each step monitors for runtime exceptions, console errors, unhandled rejections, and empty rendering. **Empty** means the render carries neither text nor an element that is content on its own (an image, a control, a status region) — a tree of empty containers is a blank page, not a render. Forms are submitted directly, after the fields inside them: a `form` usually has no submit button to click, and where it has one, whether a synthetic click submits it is activation behaviour that differs per DOM — dispatching on the form means the same thing in all of them, and is the only path that reaches a `ui.submit` reducer for a form written without a button. It automatically detects the class of bugs previously verified by a human in the browser, such as "the type passes, but it calls a method that doesn't exist in the runtime and crashes on operation" or "it doesn't render." It is general-purpose and has no app-specific knowledge.

An effect on a standard capability that needs a host provider ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)) fails the run when it is called, even when an `.err` reducer takes the error: `effect "<name>" fails on every call: the runtime has no <cap> of its own, and mount() was given no provider for it`. Such a reducer would run on every call in the page as well. A capability that `kumiki.caps.json` lists is the host's, and a call on it is an issue only when no `.err` reducer takes its error.

When the run is over, smoke disposes the mount. What disposing throws and each error it logs are issues of a `dispose` phase, after those of the run, and fail it as any other issue does. A smoke run that throws before its report is built still disposes the mount; its own throw is what the caller gets, and what disposing logs or throws goes to the console.

Like `kumiki test` ([Output](#_8-7-1-output)), it prints the warnings of its compile on stderr ahead of its own output; they change neither the output nor the exit code.

Real rendering in a browser (CSS layout, real focus, etc.) cannot be fully reproduced by a headless DOM. The **real-browser tier** for that is `@kumikijs/e2e` (Chromium / Playwright), which runs in the **same scenario format** as the headless-DOM tier. The state oracle is likewise `window.__kumikiApp.live`, and displayed text is `innerText` (visible only). In addition, it has browser-only assertions:

- `focused`: that the specified selector is actually focused (detects focus-stealing bugs on re-render)
- `visible` / `hidden`: that it is really visible/invisible per computed style (`display:none`, etc.)

Because it is heavy (browser binaries), it is not included in the default CI tests; it is an opt-in layer used for verifying focus, layout, and real rendering, and for final verification. The **correctness** of results cannot be judged by smoke; the layer-3 assertions handle that.

**Fixture shape (`.browser.json`).** A `.browser.json` is the same JSON as a `scenario.json` — `{ "steps": [{ "label"?, "do"?, "expect"? }, ...] }` — with these intentional differences from the scenario tier:

- `expect` may additionally use the browser-only assertions `focused` / `visible` / `hidden` / `animating` described above, and `elementState`. `visible`, `hidden` and `animating` take one text or a list of them, as `domIncludes` does.
- Uncaught JS exceptions and `console.error` output are **always fatal** at this tier — a real defect must not slip through as "green with warnings". `expect.noErrors` is accepted for scenario-format compatibility but is redundant here. A step whose action could not run is reported as `actionError` and fails the step, exactly as at the scenario tier, and what the app throws while an action runs is an error at both. A page, a frame or a browser that goes away under an action is neither the fixture's fault nor the app's, so it is reported on a channel only this tier has, `driverError`, which fails the step as well; where the page is gone for good, the run ends at that step and reports the ones before it. An `actionError` is kept off the always-fatal error list because a fixture's own broken selector is not a defect in the app. `{fill}` names the element it matched, which Playwright's own refusal does not, so **a selector that drifted onto a wrapper** reads the same message in both tiers. A control the platform refuses is likewise refused here in the same words, by the same rule — asked before Playwright's own actionability, which would otherwise answer three seconds later and, for `{focus}`, not at all.
- `effects: { ... }` (the scenario tier's capability-boundary mock) is **not supported**, and a fixture carrying one is refused rather than run — the browser tier drives a real Chromium against the real DOM/CSS on purpose, and silently ignoring the block would leave a fixture believing its requests were stubbed while they left the machine. The `expect` keys and action kinds are a closed set here too — the scenario tier's, minus `errorIncludes` and `boundaryFired`, plus the browser-only names above and `setProperty` — checked before the page is opened, values as well as kinds. `actionErrorIncludes` is **not** among the ones removed: the refusal it asserts comes from a rule both tiers ask, so a fixture asserting one has to be runnable at both — save a `{submit}` the browser's constraint validation stopped, which only this tier runs ([below](#a-submit-the-form-holds-back-is-refused)). `errorIncludes` asks the runner to *require* an error, which this tier treats as fatal, so a fixture using it is refused rather than left unevaluated. `{submit}` calls `requestSubmit()` rather than dispatching an event, because running the real thing — constraint validation included — is what this tier is for; a submit that validation stops is refused rather than passed.
- `{key}` and `{hover}` are a real key press and a real pointer move, so they show what a dispatched event cannot. A `{key}` carries the physical key as `code` (`"k"` is `KeyK`, by the US layout), takes modifiers as `"Shift+K"`, sends the whole `keydown` / `keypress` / `keyup` sequence, and does what the key does: a letter types into the field and Enter in a form submits it. It goes to the element that holds focus, so the step focuses the match first, and on an element that takes no focus it is refused, naming the element, where the scenario tier dispatches on it all the same. A `{hover}` moves the pointer onto the element's box, so `:hover` styles apply, and an element that something covers, or that has no box, fails the step. The pointer stays there: a second `{hover}` on the same element enters nothing, where the scenario tier fires a `mouseenter` for each. Both tiers take the same two actions, so a fixture moves up a tier as it is written, and one that must hold at both asserts what they share.
- The runner serves the compiled app on a fixed intercepted origin (`http://kumiki.local/`), so the default history-based router runs as it would in production — `navigate` actions round-trip through real `history.pushState`. There is no per-fixture router-mode switch.

Drop a fixture at `packages/examples/features/<name>.browser.json` or `packages/examples/regressions/<name>.browser.json` (paired with the sibling `<name>.kumiki`), or `packages/examples/apps/<app>/<any>.browser.json` (paired with `app.kumiki` in the same directory) and `pnpm test:e2e` picks it up automatically — one Playwright test per fixture. `kumiki-e2e <file> <scenario.json> [--headed]` remains the single-fixture CLI wrapper (same runner, own Chromium).

`@kumikijs/mcp` provides an equivalent `kumiki_smoke`, allowing an AI agent to self-verify after editing.

#### HTTP requests are answered from a file {#http-requests-are-answered-from-a-file}

The headless tiers never reach the network. `kumiki smoke` runs an app's HTTP effects as they are written — each request is built, sent and decoded — and answers them from a **fixture**: a JSON file beside the source, under the program's name. `app.kumiki`, whether a file or a [program directory](./language.md#_1-1-2-the-files-of-a-program), reads `app.http.json`.

```json
{
  "GET /quote": { "json": { "text": "Make it work.", "author": "Kent Beck" } },
  "GET /quotes": [
    { "json": [] },
    { "json": [{ "id": 7, "text": "Make it work." }] }
  ],
  "POST /quotes": { "status": 503, "text": "busy" },
  "DELETE /quotes/7": { "status": 204 }
}
```

- **A key is a request**: its method in capitals, a space, and the path of the URL it is sent to, from the `/` on. The origin is not part of the key and the whole path is, the path of an `app.http` `base-url` ([HTTP §6.3.1](./http.md#_6-3-1-injecting-global-headers)) included: under `https://api.example.com` a request for `/quote` is `"GET /quote"`, and under `https://api.example.com/v1` it is `"GET /v1/quote"`. A key that carries a query (`"GET /quotes?tag=a"`) answers the request with exactly that query and is looked up first; a key without one answers the path whatever its query.
- **A value is a response, or a list of responses.** A response is an object of `status` (a whole number from 200 to 599, and 200 when left out), `json` (the body, serialized, with `content-type: application/json` unless `headers` names one), `text` (the body as written; `json` is the body when both are there) and `headers` (an object of strings). A list is answered in order, one response to each request the run sends to its key, and its last response repeats.
- **The file is closed.** A document that is not an object, a key that is not a request, an empty list, a value that is not a response, a key a response does not take, and a `status`, `text` or `headers` of another type are each a problem in the file. The run reports every one of them with the file's path, and does not start. Read leniently, a key no request can match and a body written where no response reads it — at the top of the response, or under `body` — answer something other than what the file says, and the run stays green on it.
- **A request the fixture does not answer fails the run**, in the phase that sent it: `no HTTP fixture for GET /quote — add "GET /quote" to <dir>/app.http.json (the headless tiers never reach the network)`. The request is not attempted. It fails the run even when the app has an `.err` reducer for it: what the app does with an answer nobody wrote is not what the run was asked to show. A run that has no file to read a fixture from — a source handed to `kumiki_smoke` without a `path` — says that instead: `the run has none: a program run from its file reads the .http.json beside it`.
- **The run asks only for what the app sends while it lasts.** `kumiki smoke` waits 20 ms after the mount and after each interaction, and then disposes the app, which cancels what is pending. A request that the backoff of a `retry=` or a `debounce` would send later than that is not sent: the responses a list holds for it are not read, and a response the file lacks is not reported. A retry is shown by a scenario, which scripts the effect's results in order and waits past the backoff.
- **A body the decoder refuses is an answer like any other.** The effect resolves as an err ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)) and its `.err` reducer takes it, as in a browser, so the run stays green: a fixture may answer so on purpose, to show what the app does then. The run fails where an err always fails one, for an effect with no `.err` reducer: `effect "loadQuote" returned an error with no .err reducer: decode failed: missing at .text`.

`kumiki_smoke` reads the fixture beside the `path` it is given, as the verb does.

A scenario does not answer from this file. `kumiki run` replaces each effect's result by the effect's name, from the scenario's `effects` (the effect script, below), so no request is built and no body is decoded: a scenario shows what the app does with a result, and `smoke` with the fixture shows that the requests the app sends are the ones the file answers. Neither asserts that a response decodes as the type the effect declares. `kumiki run` installs the fixture all the same, so a file that is not one is refused there too. `kumiki test` runs no effect and reads none.

### Example-corpus guard: runtime truth, not just compilation

The example corpus (`packages/tests`) is the standing guarantee that **a broken example never merges**. Compiling is not enough: a value dropped during lowering compiles cleanly and mounts, yet renders an empty node. So every example must:

- compile, including under `strictA11y`, and call only runtime helpers the runtime exports;
- mount in a headless DOM (happy-dom), survive `smoke`, and render no text node that is literally `"undefined"`;
- pass every test block it has (`reducer-test`, `tile-test`, `property-test`, `episode-test`), run as `kumiki test` runs them;
- pass its scenario, if it ships one (every app example does).

These run in default CI, with no browser binaries.

### Scenario Execution (the bridge from layer 2 to 3) and the Autonomous Loop

`kumiki run <file> <scenario.json>` (MCP: `kumiki_run_scenario`) drives the app with a **scenario** and returns a structured trace for each step. This becomes the foundation for a "generate → execute → observe → fix loop without a human in the loop."

Like `kumiki test` ([Output](#_8-7-1-output)), it prints the warnings of its compile on stderr ahead of its own output; they change neither the output nor the exit code.

- **Action**: `{dispatch, payload?}` (fire a reducer by name) / `{clickText}` / `{click}` / `{focus}` / `{blur}` / `{key, value}` / `{hover}` / `{fill, value}` / `{choose, value}` / `{navigate}` / `{submit}` / `{wait}`. `{focus}`, `{blur}`, `{key}` and `{hover}` dispatch a real DOM event on a selector match — `FocusEvent`, a `KeyboardEvent` carrying `value` as its `key`, and a `mouseenter` — so the scenario tier alone verifies the `addEventListener` wiring that feeds `ui.focus` / `ui.blur` / `ui.key` / `ui.hover` reducers. Each is dispatched on the element the selector matches, which is where the runtime attaches its listener. `keydown` bubbles from there, which is what lets `ui.key(Container)` be driven from a focusable descendant; `focus`, `blur` and `mouseenter` do not bubble, and a browser fires a separate `mouseenter` on each ancestor rather than propagating one. A `check`, `radio` or `switch` has its `id` on the `<input>` and its `mouseenter` listener on the `<label>` around that, so a `{hover}` that matches the `<input>` is dispatched on both. `{focus}` and `{blur}` are the exception when the match is a wrapper, a `<label>` or a `<details>`, neither of which takes focus itself. `{focus}` is dispatched on the element that takes focus for the match, which is the match itself unless the match is a wrapper. A browser that focuses a `<label>` focuses the control it labels, so `{focus}` on one lands on that control. A browser that focuses a `<details>` moves focus nowhere; the scenario tier dispatches on its `<summary>`, where nothing listens. A `{blur}` whose match is a wrapper fires nothing, as `blur()` in a browser does nothing on an element that does not hold focus. So neither event reaches a listener on the `<label>` a `check`, `radio` or `switch` renders, or on a `details`'s `<details>`, in either tier, as [W0212](./errors.md#w0212-ui-event-tile-mismatch-warning) and [W0213](./errors.md#w0213-handler-on-inert-tile-warning) say, and a `{blur}` on a `label(for=…)` does not reach the control it names. A `ui.key` reducer's payload carries `key` and `code`: only `key` is set from this tier, since a `code` names a physical key that a scenario asking for `"Enter"` has not chosen. `{submit}` dispatches the form event a `ui.submit` reducer listens for; its selector may name the form or anything inside it, since a `form` tile carries no id unless its author gave it one. A form whose bound fields fail validation does not call its reducer ([forms.md §5.2.2](./forms.md#_5-2-2-submit-behavior)), and a `{submit}` it holds back is refused rather than passed ([below](#a-submit-the-form-holds-back-is-refused)). `{fill, value}` writes to an `input`, a `textarea` or an `editable`, and is refused — naming the element it did match — on anything else, so a selector that drifts onto a wrapper fails rather than assigning a property nothing reads. `{choose, value}` takes, from a `select`, the option whose label is `value`, compared with whitespace trimmed and runs of it collapsed on both sides, and only when no option carries that label, the one whose value is `value` exactly. An option's value is the key the `select` tile writes into it ([Value Matching of select](./runtime.md#_10-3-8-value-matching-of-select)): `"b"`, quotes included, for the Text `b`. A selector matching a `<label>` drives the control it labels. `{choose}` aimed at anything else, an element inside a `<label>` included, is refused, naming the element it matched (`#box matched <div>, which holds no options to choose`); one whose `select` has no option matching either way fails as `no option "Zed" in select #pick`; and one naming a disabled option is refused as a disabled control is ([below](#a-step-cannot-drive-a-control-the-platform-refuses)). Both tiers apply this one rule, so a step lands on the same option at both. `{wait}` settles for that many milliseconds on top of the step's own settle, which is how a debounce window, a retry backoff or a timer is observed — a step with no action does not settle at all.
- **Observation**: after each step, record `state` (a slot snapshot), `domText`, `errors`, and `emits` (the fired effects). An action that could **not run** — a selector matching nothing, a `fill` aimed at an element that holds no text, a checkbox and a radio button included, a `{choose}` that leads to no `select` or names none of its options, a `{dispatch}` naming a reducer the app does not have (`no reducer named "<name>"`, followed by `— did you mean "<declared>"?` when a declared name is close, or by every declared name tied for closest, as in `— did you mean "addA" or "addB"?`) or one whose `#id` scope the payload does not carry, **a control the platform would refuse to drive** (see [below](#a-step-cannot-drive-a-control-the-platform-refuses)), a `{submit}` **the form held back** or the browser's constraint validation stopped (see [below](#a-submit-the-form-holds-back-is-refused)), a `{navigate}` whose target is not a place in the app (a path of it, or a URL on the page's own origin, [routing §3.3.2](./routing.md#_3-3-2-writing-it-as-an-effect)), or a selector no engine reads — is recorded separately, as `actionError`, and fails the step. It is not an `error`: nothing was observed about the app, so neither `noErrors` nor `errorIncludes` sees it. What the app throws while the action runs is the app's, so it is an `error`: a panic as the console reported it, and a throw that escapes the reducer a `{dispatch}` or a `{navigate}` runs as `<action> threw: <message>`, such as `dispatch save threw: the logger broke`. There `errorIncludes` matches the `<message>` alone, since the step, not the app, wrote the rest. Folding the two together let a fixture assert that its own mistake happened (`{"do": {"key": "#typo", "value": "Enter"}, "expect": {"errorIncludes": ["no element"]}}` passed, having pressed nothing).
- **What is printed**: `kumiki run` prints each step's verdict with its errors, refusals and failed assertions. `kumiki_run_scenario` returns that too, and what the run observed, so an agent reads what happened instead of guessing. It opens with the slots the app mounted with. Under each step come `changed:`, the slots whose value the step changed, and one `emits:` for each effect that ran, with its input, a standard effect such as `toast` or `navigate` among them. A step that failed adds `page:`, the first 1000 characters of its `domText` and, when there are more, how many there are. The final state closes it. As in the episode log ([Runtime §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)), a `volatile` slot is left out of all of these, and `[volatile]` stands for a text one held, in an effect's input and in the page's text. A text of three characters or fewer is hidden in the page's text only where it is no part of a longer word. An assertion that names such a slot still prints its value.

  ```text
  mounted: {"email":"","sent":0}
  [ok] step 0: fill #email="a@b.c"
      changed: {"email":"a@b.c"}
  [FAIL] step 1 (send): clickText "Send"
      assert: DOM should include "Welcome"
      changed: {"sent":1}
      emits: login({"email":"a@b.c","password":"[volatile]"})
      page: "Send Signing in…"

  scenario FAILED
  final state: {"email":"a@b.c","sent":1}
  ```
- **Assertion (expect)**: `{ noErrors?, errorIncludes?, actionErrorIncludes?, boundaryFired?, state?, domIncludes?, domExcludes? }` — a **closed set**, as the action list above is. A key outside it fails the run rather than being skipped, and the browser-only names (`focused` / `visible` / `hidden` / `animating` / `elementState`, and the `setProperty` action) fail with a message naming the tier that owns them, so a `.browser.json` **whose assertions are browser-tier** is refused instead of passing having checked nothing. A fixture that happens to assert only what a headless DOM can answer runs here unchanged, and one in the corpus does. The document itself is closed the same way — `steps` (required, and non-empty: a scenario that asserts nothing must not report success) plus `effects` / `defaultEffect` — so a misspelled `steps` is named rather than read as absent. So is a step: it has `do`, `expect` or both, may have a `label`, and has no other key, and an action takes only the fields the list above gives it. Each value is checked for its shape. `domIncludes`, `domExcludes`, `errorIncludes` and `actionErrorIncludes` take one text or a list of them, and no text in them is empty, since every text includes the empty one. `noErrors` is `true` or left out: `false` would assert nothing. `boundaryFired` is `true` or `false`, and `state` is an object. A key that is not known is reported with the known one it is closest to. A scenario is validated before the app is mounted, and every problem in it is reported at once. `state` is a **partial match against slot state** (dot-separated paths allowed): an object matches a value that holds every key it names, whatever else the value holds, and `{}`, which names none, matches only an empty `Map`, `Set` or `List`. A `Bytes` slot is expected as its base64 text or by the bytes at its indexes. Any other value is expected in the form the program holds it in ([HTTP §6.1.4](./http.md#_6-1-4-the-decoder-type)): a record, a `Map` and a `Set` as an object, a `List` as an array, and a value of a union, an `Option` or a `Result` as an object whose `_tag` names the variant, with its payloads in `_0`, `_1`, …. So a slot holding `Loaded(q)` is expected as `{"_tag": "Loaded"}`, or with `"_0"` to match the payload too, and the bare name `"Loaded"` matches no variant. A script's `value` is written in the same form. `errorIncludes` is the counterpart to `noErrors` — each substring must appear in some error reported during that step — for contracts whose whole point is that the runtime *surfaces* something, such as a reducer batch a refinement rejected ([batching](./runtime.md#a-batch-commits-all-or-nothing)) or an effect error no `.err` reducer consumes. It is scenario-tier only: the browser tier treats any reported error as fatal. It can only be satisfied by an error the app reported — a step whose action could not run reports `actionError` instead, and fails. `actionErrorIncludes` is that other channel's counterpart: each substring must appear in the step's `actionError`, and a matched one moves to `expectedActionError` and stops failing the step. It exists because a refusal is often the behaviour a fixture means to assert — "the save button is disabled while the save is in flight, so clicking it does nothing" had no spelling before it, and the step that drove the disabled control passed whether the guard held or the reducer simply did not exist. It is one-directional in the other sense too: a step that asks to be refused and is **not** refused fails, so the day the rule stops refusing, every fixture asserting a refusal goes red rather than green. `boundaryFired: true` asserts that an `error-boundary` ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)) caught a panic since the previous step, and `false` that none did. The first step's answer includes the mount. A panic a boundary caught is one the program handled, so it is no `error` and `noErrors` passes on it; this is how a step tells a fallback from a tile that never broke, without knowing the fallback's words. It answers for the step, not for the screen: a later step whose render keeps the fallback up catches the panic again, and one that renders nothing catches none. The trace carries what was caught as `caughtPanics`, `{message, tile}` each, a repeated one once, and `kumiki run` prints them under the step. It is scenario-tier only as well. Because you can verify state rather than DOM text, it can mechanically detect **non-exception behavior bugs** (the class a human notices by clicking), such as "a select always ending up at the last option." This is equivalent to making the acceptance criteria (AC) of TDD executable.
- **What the DOM assertions read**: `domIncludes` / `domExcludes` read the text of the mount root **and of the runtime's overlays** — the toast banner (`data-kumiki-toast`, [Standard Library §2.6.2](./stdlib.md#_2-6-2-toast)) and the confirm dialog (`data-kumiki-confirm`, [Standard Library §2.6.5](./stdlib.md#_2-6-5-confirm)), which the runtime renders in `<body>` rather than under the root. A step can therefore assert what a toast says or what a confirm asks. Each is read on its own, so a substring does not match across the end of one and the start of the next. `domText` is that text with runs of whitespace collapsed, so a substring copied from it matches only where the text it came from has the same whitespace. A run reads every overlay that appears in the document during the run, including one that another app mounted in the same document opens; one already there when it starts — left by an earlier run or test sharing the document — is not read. A `{click}` whose selector matches nothing under the root is looked for in those same overlays, and nowhere else. At teardown, disposing the mount closes any confirm the app left open ([Lifecycle §7.6](./lifecycle.md#_7-6-confirmation-dialogs)), and the run removes every toast that appeared during it, since a toast may have seconds left on its timer, or no timer at all, and with them the toast stack it leaves empty; a stack still holding another app's toast stays, and so does another app's confirm, open for that app to close. The browser tier reads the same overlays, as `innerText`, beside the roots it mounts apps into; it loads a fresh page for each run, so every overlay on it is the run's own.
- **effect script**: `effects: { <name>: [{outcome, value}, ...] }` replaces HTTP / Storage results in order, keeping the loop deterministic and network-independent. A scripted outcome takes the place of the provider's result, so it is read as one: an `err` on a `storage.*` / `session.*` / `indexed.*` effect reaches `.err` as the `Text` its `out=` declares, read the way that effect reads a provider's err value ([Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)) — a `Text` as written, a record with a `Text` `message` as that field (`{"message": "blocked"}` is `"blocked"`), anything else as its JSON text (`42` is `"42"`), and a script with no `value` as `"undefined"`, which is what a provider's err with no `value` delivers. A scenario therefore cannot store in a `Text` slot what the app could never put there. An `err` on any other capability (an `HttpError`, a custom capability's own `E`) reaches `.err` as the script writes it. A script is an object with an `outcome`, `"ok"` or `"err"`, and an optional `value`, and no other key; `defaultEffect: {outcome, value}`, the result of an effect that has no script or an empty list, is one too. `effects` maps each effect's name to a list of them, taken in order, and the list's last script repeats once it runs out. Each of these is a problem in the document: `effects` that is not an object, a name the app has no effect of (`the app has no effect named "sav" — did you mean "save"?`), an effect whose scripts are not a list, an entry that is not an object, a script with no `outcome` or one such as `"outcome": "error"`, and a key such as `vaule`. Each is named by its path (`effects.loadSession[2].outcome`, `defaultEffect.outcome`) and reported before the app is mounted, with the document's other problems. Run, such a script would not fail where it is wrong. A script under a misspelled name answers nothing, and the effect it was written for answers `defaultEffect`. An `outcome` that is neither, or missing, as on an entry that is text, a number or a list, reaches the app as the effect's err, which an `.err` reducer takes as if the provider had failed, so the scenario can pass: one that asserts only that an error shows does. A misspelled key runs as a script with no `value`. A `null` entry runs as `defaultEffect`, and so does a script written on its own rather than in a list, and so does every effect when `effects` is not an object.
- **Teardown**: the run disposes its mount before it returns, so nothing outlives the report — a `timer` reducer's interval stops, the host lifecycle listeners come off, and the shape is free to be mounted again. Only a request that an `app.stop` reducer emitted finishes the attempt it is in ([runtime §10.4.7](./runtime.md#_10-4-7-dispose)). The rendered DOM goes with it, so a caller that needs to inspect elements rather than `domText` mounts the app itself. Disposing is part of the run: what it throws, such as a host logger's hook throwing as it commits the episode of an effect disposing cancelled ([runtime §10.4.7](./runtime.md#_10-4-7-dispose)), and each error it logs are reported in one more step after the scenario's, with `action` `"dispose"` and those `errors` (a throw as `dispose threw: <message>`). That step fails, so the run does, and the steps before it are reported as they were. A run whose disposing reports nothing ends with the scenario's last step. A mount that throws once the app has started disposes the app itself ([Lifecycle §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)); what that reports, and anything else logged during the mount, is on the step for the mount ahead of `mount threw: <message>`, in the order it happened, as `smoke` lists them in its `mount` phase. A run that throws before its report is built still disposes its mount. Its own throw is what the caller gets, and what disposing logs or throws then goes to the console, since there is no report for it to go into.

#### A step cannot drive a control the platform refuses

A scenario exists to answer "does this app work when a user drives it". Writing the value and dispatching the event bypasses the platform, so a `fill` on a `disabled` field used to move the slot and run the `ui.input` reducer — green, and asserting behaviour the product cannot produce. That is the expensive direction: an app disables a field for a reason (a pending save, an unauthorized user), the scenario types into it anyway, and the tier reports that the guard holds when nothing was tested.

Before a verb drives a control, one rule decides. What each verb asks of the control:

| asks | verbs |
|---|---|
| a gesture | `{click}`, `{clickText}`, `{choose}`, `{focus}`, `{blur}`, `{key}` |
| typing | `{fill}` |

and what a control refuses:

| state | refuses | reported as |
|---|---|---|
| `disabled` | both | `disabled` |
| `readonly` | typing | `readonly` |
| `contenteditable="false"` | typing | `not editable` |

A refused step reports `actionError` and fails, naming the control and the reason; `expect.actionErrorIncludes` is how a fixture asserts the refusal instead. It matches the refusal alone rather than the whole `actionError` channel, so a step cannot claim one on a selector that matched nothing — `no element matching selector #save-disabled` contains `disabled`, and claiming it would be the same "passed having tested nothing" one level up.

All three drivers ask it: both scenario tiers, and `kumiki smoke`, which exercises whatever controls it finds. Smoke *skips* a refused control rather than reporting it — it runs no written script, so a control it cannot drive is nobody's mistake — but firing at one lied in both directions, reporting a reducer behind an unreachable button as a defect and hiding a guard that stopped working.

Three consequences are deliberate, and each is measured against Chromium rather than read off the HTML spec ([`disabled-controls.spec.ts`](https://github.com/kumikijs/Kumiki/blob/main/packages/e2e/tests/disabled-controls.spec.ts) is that measurement kept as a test):

- **`{hover}` is not a control verb.** Chromium fires `mouseenter` on a `disabled` `<input>` and on a `disabled` `<button>`, so a `ui.hover` reducer on one does run. Refusing the step would invent a rule the platform does not have — which is the opposite bug, and the worse one, because it reports a working program broken.
- **`readonly` refuses the typing alone.** A readonly `<input>` is focusable and does receive `keydown`, so `{focus}` and `{key}` still drive one.
- **An `editable` reports `not editable`, not `disabled`.** `disabled` and `readonly` both render `contenteditable="false"` on it and nothing in the DOM distinguishes them, so the reason given is the one that is true.

`{submit}` targets a form rather than a control, and `{dispatch}` / `{navigate}` drive a seam rather than the DOM, so none of them asks this. A verb aimed at the `<label>` around the box of a `check`, a `radio` or a `switch` is judged by the `<input>` inside it, the one that has the tile's id, because a browser judges the control rather than the label. A verb aimed at something *inside* a disabled control — the spinner a `loading` button renders, say — is judged by that control, because the event a driver dispatches reaches it.

A `{choose}` naming a disabled `<option>` — a `placeholder`, or an option inside a disabled `<optgroup>` — is refused the same way, as `option "<value>" is disabled`: a user cannot pick it, and Playwright will not select it.

#### A `{submit}` the form holds back is refused {#a-submit-the-form-holds-back-is-refused}

A `form` calls its `ui.submit` reducer only while every field it binds passes validation ([forms.md §5.2.2](./forms.md#_5-2-2-submit-behavior)). A held-back submit leaves nothing behind — no error, no state change — so a `{submit}` step used to pass whether the reducer ran or not, and a fixture expecting a submit read green while the gate held it back.

The form tile writes down which bound fields held the submit event back, and the step reads that record for the event it caused. A held-back submit reports `actionError` and fails, naming every field that held it back: `submit #email: the form held the submit back — the field bound to email fails its validation`. A field is named by what it binds: the slot when the control binds a whole slot (`email`), and the path when it binds part of one (`form.age`, `rows[0].email`). With two or more fields the wording is plural, the names comma-separated in the order the form's controls bind them, so a form that binds the record `form` field by field and shows an empty name and email says `the fields bound to form.name, form.email fail their validation`. A slot that fails in a part none of the form's controls binds is named by the slot, after the fields that bind part of it: with the control of `form.name` alone, a `form` whose `code` fails too says `the fields bound to form.name, form fail their validation`. `expect.actionErrorIncludes` claims it like any other refusal (`["the field bound to email fails its validation"]`), and a step that asks for it on a submit that went through fails. A submit that goes through passes with no `actionError`, and so does one aimed at a form with no `ui.submit` reducer, which has nothing to hold back.

Both scenario tiers judge the gate's decision with the same rule (`submitFault`) on the same record — written by the form tile, read through the mount's `_submitHeldBy` seam of the app that owns the form — so whenever the form tile sees a submit event, the two report the same thing in the same words. The message names the fields, not why they fail — a refused value, text that reads as no value of the bound type, and a failing default all hold the form back, and which one it was is the field's own `error(field=…)` to say.

The tiers differ in how the event arrives, and so in whether the form tile sees it. The scenario tier dispatches the submit event on the form itself, which **skips the browser's constraint validation**: `required`, and the checks an input's `type` brings (`type="email"`, `type="number"`, …), stop nothing there. The browser tier calls `requestSubmit()`, which runs constraint validation first unless the form says `novalidate=true`, and a control that fails it stops the submit before any submit event fires — the form tile never sees it, and no reducer runs. That step is refused too, naming each control and the `ValidityState` flags it fails: `submit #name: the browser's constraint validation stopped the submit before the form saw it — <input type=text id=name> reports valueMissing`, claimable as `["<input type=text id=name> reports valueMissing"]`. So a form whose controls fail a constraint can submit at the scenario tier and be refused at the browser tier: a fixture shared by both drives it with controls that meet their constraints, or asserts the refusal in its `.browser.json` alone.

Only `{submit}` is judged this way. A `{click}` on a submit button runs the same gate, but the step it reports on is the click, which the platform delivered. Implicit submission — Enter in a field — is not a submit step either: the scenario tier's `{key: "Enter"}` dispatches a `keydown`, which the DOM there does not turn into a submit at all, and the browser tier's, which does submit, reports on the key it pressed. A step that means to submit says `{submit}`.

Why this works cleanly in Kumiki: because state is explicit (slots), the oracle is trustworthy; because events are declarative (reducer names), it can be driven precisely; and because effects can be mocked at the capability boundary, it is reproducible. The agent generates "app + scenario (AC)" from requirements and self-corrects by reading the trace, so the human only needs to state the requirements once. `kumiki skills get iterate` ([AI editing §9.2.6](./ai-edit.md#_9-2-6-skills-diagnostics-and-the-spec)) describes the loop.

## 8.11 Next

- AI editing and automatic fixing → [AI Editing](./ai-edit.md)
- Runtime internals → [Runtime](./runtime.md)
