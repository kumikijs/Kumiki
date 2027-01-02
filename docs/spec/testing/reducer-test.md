# 8.2 `reducer-test` {#reducer-test}

A `reducer-test` runs one `reducer` once, and compares the values it leaves in the `slot` definitions and the effects it emits.

```kumiki fragment
type TodoId = nominal Text
type Todo   = {text: Text, done: Bool}

slot draft : Text              = ""
slot todos : Map(TodoId, Todo) = {}

effect save
    cap         = storage.write
    in          = Map(TodoId, Todo)
    out         = Result(Unit, Text)
    map-request = {key: "todos", value: $1}

tile AddForm = form(input(bind=draft), button(text="Add", type="submit"))

reducer add
    on=ui.submit(AddForm)
    do= todos[TodoId.fresh()] := {text: draft, done: false}
        draft := ""
        emit save(todos)

test add-saves =
    reducer-test add
        given  = {slots: {draft: "Milk"}, event: {type: ui.submit, target: AddForm}}
        expect = {
            slots:   {todos: {<any-id>: {text: "Milk", done: false}}, draft: ""},
            effects: [save(<slots.todos>)]
        }
```

## 8.2.1 Syntax {#syntax}

A `reducer-test` is written in this form ([notation](../language/program.md#notation)).

```ebnf
reducer-test ::= 'reducer-test' identifier
                 'given'  '=' '{' (given-part (',' given-part)*)? '}'
                 'expect' '=' '{' (expect-part (',' expect-part)*)? '}'

given-part   ::= 'slots' ':' record | 'running' ':' '[' (running (',' running)*)? ']'
               | 'event' ':' event | 'mocks' ':' mocks
               | 'time' ':' expr | 'random' ':' expr | 'fresh' ':' expr
expect-part  ::= 'slots' ':' record | 'effects' ':' '[' (emitted (',' emitted)*)? ']' | 'panic' ':' expr

running      ::= identifier ('(' expr? ')')?
event        ::= '{' (field (',' field)*)? '}'
mocks        ::= '{' (identifier ':' mock (',' identifier ':' mock)*)? '}'
mock         ::= outcome | 'delay' '(' expr ',' outcome ')' | 'stream' '(' list (',' outcome)? ')'
outcome      ::= 'ok' '(' expr ')' | 'err' '(' expr ')'
emitted      ::= identifier ('.' 'refetch')? ('(' expr? ')')?
```

| Section | Meaning |
|---|---|
| `given.slots` | [Values of `slot`](./tests.md#slots) before the `reducer` runs |
| `given.running` | [Requests that are running](./tests.md#running) before the `reducer` runs |
| `given.event` | [The event](./tests.md#event) that the `reducer` takes |
| `given.mocks` | [Results of effects](#mocks) |
| `given.time`, `given.random`, `given.fresh` | [The values of `now`, `random()` and `fresh()`](./tests.md#environment) |
| `expect.slots` | Values of `slot` after the `reducer` ran |
| `expect.effects` | [The effects emitted](#effects), in order. When it is left out, no effect may be emitted |
| `expect.panic` | [A part of the message](#panic) of the panic |

## 8.2.2 `expect.effects` {#effects}

Each element of `effects` names one effect that is emitted.

| Written as | Matches |
|---|---|
| `save` | an `emit` of `save` with any value |
| `save(todos)` | an `emit` of `save` with that value |
| `reload()` | an `emit` of an effect of `in=Unit` |
| `load-user.refetch(1)`, `load-user.refetch` | a [`refetch`](../language/effects.md#share), which no other form matches |

- An `effect` that does not exist is [E0104](../errors/effects.md#e0104).
- An element that names no effect, such as `5`, is [E0713](../errors/tests.md#e0713).

## 8.2.3 Wildcards {#wildcards}

A wildcard stands for a value that the test cannot know in advance. It can be written only in the `expect` of a `reducer-test` ([E0109](../errors/tests.md#e0109)).

| Written as | Matches |
|---|---|
| `<any-id>` | any value |
| `<slots.todos>` | the value that `todos` holds after the `reducer` ran |

A wildcard can be written as a value, as the key of a `Map`, as an element of a `Set`, and as the value of an effect. As a key or an element, one wildcard matches one entry: `{<any-id>: "a", <any-id>: "b"}` matches a `Map` of exactly two entries, one holding `"a"` and the other `"b"`.

## 8.2.4 `expect.panic` {#panic}

`panic` expects the `reducer` to [panic](../lifecycle/errors.md#panic). The test passes when the message contains the text.

```kumiki fragment
slot items : List(Text) = []
slot first : Text       = ""

tile FirstBtn = button(text="First")

reducer pick on=ui.click(FirstBtn) do= first := items[0]

test pick-from-empty =
    reducer-test pick
        given  = {slots: {items: []}, event: {type: ui.click, target: FirstBtn}}
        expect = {panic: "out of range"}
```

- An empty text is [E0718](../errors/tests.md#e0718).
- Without `mocks`, `slots` and `effects` cannot be written beside `panic` ([E0717](../errors/tests.md#e0717)).
- When a `reducer` panics in a test without `panic`, the test fails.

## 8.2.5 `given.mocks` {#mocks}

`mocks` gives the results of the effects. The test then also runs the `reducer` definitions that take those results, until no result is left.

```kumiki fragment
type User = {id: Text, name: Text}

slot users : Map(Text, User) = {}

effect load
    cap         = http.get
    in          = Text
    out         = Result(User, HttpError)
    map-request = {url: "/api/users/{id}", params: {"id": $1}, decode: Decoder.Json(User)}

tile LoadBtn = button(text="Load")

reducer request on=ui.click(LoadBtn) do= emit load("u1")
reducer loaded  on=load.ok($user, $id) do= users[$id] := $user

test load-fills-users =
    reducer-test request
        given = {
            event: {type: ui.click, target: LoadBtn},
            mocks: {load: ok({id: "u1", name: "Alice"})}
        }
        expect = {slots: {users: {"u1": {id: "u1", name: "Alice"}}}}
```

| Written as | Result |
|---|---|
| `ok(value)` | succeeds. `ok(())` for `Unit` |
| `err(error)` | fails |
| `delay(300, ok(value))` | the same as `ok(value)`. The test does not wait |
| `stream([item, …], ok(()))` | gives each item, then ends. `err(error)` in place of `ok(())` fails after the items |
| `stream([item, …])` | gives each item, and goes on. The effect is [running](../language/effects.md#running) as the test ends |

- The name is that of an `effect` of the program or of a [standard effect](../stdlib/effects.md) ([E0104](../errors/effects.md#e0104)).
- The value is of the type of the `out=` of the `effect` ([E0201](../errors/types.md#e0201)).
- `stream(…)` is for an `effect` whose `out` is a [`Stream`](../http/streams.md) ([E0713](../errors/tests.md#e0713)). `ok(())` for one is the end without an item.
- An effect with a mock is not part of `expect.effects`. Only effects without one are compared there.
- An `err` that no `reducer` takes fails the test. A `reducer` named in [`app.http`](../http/configuration.md) for the status takes it as well.
- The test fails when more than 10000 `reducer` runs follow one another.

With `mocks`, `slots` and `effects` can be written beside `panic`. They are compared with the state after the last `reducer` ran. Only the changes of the `reducer` that panicked are undone.

## 8.2.6 When a Refinement Is Not Met {#refinement}

When the `reducer` writes a value that the [refinement](../language/types.md#refinement) of a `slot` does not allow, every change of that `reducer` is undone and no effect is emitted, as when the app runs. `expect.slots` then holds the values of `given`.

```kumiki fragment
slot rating : Int where between(1, 5) = 5

tile UpBtn = button(text="+1")

reducer up on=ui.click(UpBtn) do= rating := rating + 1

test rating-stays-at-five =
    reducer-test up
        given  = {slots: {rating: 5}, event: {type: ui.click, target: UpBtn}}
        expect = {slots: {rating: 5}}
```
