# 8.1 The `test` Layer {#test}

A `test` states what other definitions of the program are expected to do. [`kumiki test`](./runner.md) runs it. A build for production does not contain it.

```kumiki fragment
slot count : Int = 0

tile AddBtn = button(text="+1")

reducer add on=ui.click(AddBtn) do= count := count + 1

test add-adds-one =
    reducer-test add
        given  = {slots: {count: 1}, event: {type: ui.click, target: AddBtn}}
        expect = {slots: {count: 2}}
```

This one runs the `reducer` `add` with `count` at 1, and expects `count` to become 2.

## 8.1.1 Syntax {#syntax}

A `test` is written in this form ([notation](../language/program.md#notation)).

```ebnf
test-def  ::= 'test' identifier '=' test-expr
test-expr ::= reducer-test | property-test | tile-test | episode-test
```

There are four kinds of test.

| Kind | What it checks |
|---|---|
| [`reducer-test`](./reducer-test.md) | the `slot` values that one `reducer` leaves and the effects it emits |
| [`property-test`](./property-test.md) | that an expression is `true` for values made at random |
| [`tile-test`](./tile-test.md) | the elements that a `tile` shows |
| [`episode-test`](./episode-test.md) | that an operation recorded in a log gives the same result when it runs again |

`given` states what the test starts from, and `expect` what it expects. Each kind takes the sections below.

| Kind | Sections of `given` | Sections of `expect` |
|---|---|---|
| `reducer-test` | `slots` `running` `event` `mocks` `time` `random` `fresh` | `slots` `effects` `panic` |
| `property-test` | `slots` `running` `event` `time` `random` `fresh` | no `expect`. The condition is written in `invariant` |
| `tile-test` | `slots` `running` `in` `time` `random` `fresh` | no sections. A `tile` expression is written |
| `episode-test` | no `given`. The log is named with `load` | `slots-equal` `no-panics` `no-errors` |

- A name that is not in the table is [E0714](../errors/tests.md#e0714).
- A section whose value is not of the form it takes, such as a `slots` that is not a record, is [E0713](../errors/tests.md#e0713).

## 8.1.2 Values of `slot` {#slots}

`slots` is a record of the names of `slot` definitions and their values.

- In `given`, a `slot` that is not written holds its initial value. Nothing is carried over from another test.
- In `expect`, a `slot` that is not written is not compared.
- A value is an expression. It has to be of the type of the `slot` ([E0201](../errors/types.md#e0201)). A `slot` that does not exist is [E0103](../errors/expressions.md#e0103).
- The [refinement](../language/types.md#refinement) of a `slot` is not checked for the values of a test.

### The current route {#route}

`slots` also takes `route`, the [current route](../routing/routes.md#route).

- In `given`, write only the fields that are needed. The others hold those of `{path: "/", pattern: "/", params: {}, query: {}, query-all: {}, hash: None}`.
- Of `query` and `query-all`, one that is written alone gives the other.
- In `expect`, write every field but `query-all` ([E0214](../errors/types.md#e0214)).
- The `$route` of a [route event](../routing/events.md) is the same value.

```kumiki fragment
slot title : Text = ""

tile TitleBtn = button(text="Read the title")

reducer read-title on=ui.click(TitleBtn) do= title := route.params.get-or("id", "none")

test reads-the-id =
    reducer-test read-title
        given  = {slots: {route: {pattern: "/posts/:id", params: {"id": "7"}}}}
        expect = {slots: {title: "7"}}
```

## 8.1.3 Events {#event}

`event` states the event that the `reducer` takes. It may be left out for a `reducer` that does not read the values of the event.

| Field | Value |
|---|---|
| `type` | The name of the event. It is written as in [`on=`](../language/reducers.md#triggers) without the parentheses: `ui.click`, `timer`, `save.ok`, `app.error` |
| `target` | The `tile` for a `ui.*` event, and the `name=` of a timer |
| any other | A value that the event carries (table below) |

An event of a `tile` or of a route may name its target in `type`: `tile.mount(Card)`, `route.enter("/")`.

| Event | Values that can be written |
|---|---|
| `ui.*` | The [values of the event](../stdlib/events.md#payload), such as `key: "Enter"`, and the data props of the element. The `shift`, `ctrl`, `alt` and `meta` left out are `false` |
| `name.item` | `value`, the item, and `key`, the value that was passed to `emit` |
| `name.ok` | `value`, the result, and `key`, the value that was passed to `emit` |
| `name.err` | `error`, the error, and `key` |
| `confirm.answer` | `value`, the value that was passed to `confirm` |
| `app.http-401` and the like | `error`, the error, and `effect`, the name of the effect that failed |
| `app.error` | The fields of [`PanicInfo`](../lifecycle/errors.md#app-error). Those left out are `""`, `None` or `"unknown"` |
| `route.error` | The fields of [`RouteErrorInfo`](../lifecycle/errors.md#route-error). Those left out are filled in the same way |

```kumiki fragment
slot status : Text = ""

effect save
    cap         = storage.write
    in          = Text
    out         = Result(Unit, Text)
    map-request = {key: "draft", value: $1}

reducer failed on=save.err($error, _) do= status := "Could not save: " + $error

test save-failed =
    reducer-test failed
        given  = {event: {type: save.err, error: "disk full"}}
        expect = {slots: {status: "Could not save: disk full"}}
```

- A `type`, a `target` or a `key` that does not match the `on=` of the `reducer` is [E0716](../errors/tests.md#e0716).
- A value that the event does not carry is [E0108](../errors/expressions.md#e0108), and a value of another type [E0201](../errors/types.md#e0201).
- For `name.item`, `name.ok`, `name.err`, `confirm.answer` and `app.http-401` and the like, a value that the `on=` of the `reducer` names is required ([E0214](../errors/types.md#e0214)).

## 8.1.4 Running Requests {#running}

`running` is a list of the requests that are [running](../language/effects.md#running) as the test starts. Without it none is.

```kumiki fragment
type Note = {id: Int, title: Text}

effect remove-note
    cap         = http.delete
    in          = Int
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/notes/" + $1.show, decode: Decoder.None}

tile RemoveBtn in=Note =
    button(text="Remove", disabled=remove-note.running($1.id))

test the-button-waits =
    tile-test RemoveBtn
        given  = {in: {id: 1, title: "Buy milk"}, running: [remove-note(1)]}
        expect = button(text="Remove", disabled=true)
```

| Written as | What is running |
|---|---|
| `remove-note` | one request. Only `remove-note.running` is `true`, and no value is known to be the one it was given |
| `remove-note(1)` | the request that was given this value |

An `effect` that does not exist is [E0104](../errors/effects.md#e0104). An element that names no effect, such as `5`, is [E0713](../errors/tests.md#e0713).

## 8.1.5 Time, Random Numbers and IDs {#environment}

[`now`, `random()` and `T.fresh()`](../stdlib/functions.md) give something else on each run. To have them give the same each time, write what they give.

| Section | Type | What it holds |
|---|---|---|
| `time` | `Time` | The value of `now`. It does not move on during the test |
| `random` | `List(Float)` | What `random()` gives, in order. Each is a number from 0 up to, but not including, 1 |
| `fresh` | `List(Text)` | The IDs that `fresh()` makes, in order |

```kumiki fragment
slot due : Time = now

tile Due = text("in " + (due.diff(now).to-ms / 86400000).floor.show + " days")

test shows-the-days-left =
    tile-test Due
        given  = {time: Time.parse("2026-03-07T09:00:00Z").get, slots: {due: now.plus(Duration.d(3))}}
        expect = text("in 3 days")
```

- They are used everywhere in the test: in the initial values of the `slot` definitions, in the other sections of `given`, and in `expect`.
- One that is left out gives what it gives in an app.
- The test fails when `random()` or `fresh()` is called more times than the list has values.
- Each time that a `property-test` tries its condition, the lists are used from the start.

## 8.1.6 Comparing Values {#compare}

An expected value and an actual value are compared as [`==`](../language/expressions.md#operators) does, except that `NaN` equals `NaN`. A record matches only when every field matches.
