# 11.11 `test` {#tests}

Errors about [`test`](../testing/tests.md) definitions.

## E0109 `test-wildcard-misuse` {#e0109}

`<any-id>` or `<slots.X>` is written outside the `expect` of a `reducer-test`, or inside a part of it that is [compared as a whole](../testing/reducer-test.md#wildcards).

```kumiki invalid E0109
slot id : Text = ""

tile NewBtn = button(text="New")

reducer new on=ui.click(NewBtn) do= id := "a"

test new-id =
    reducer-test new
        given  = {slots: {id: <any-id>}, event: {type: ui.click, target: NewBtn}}
        expect = {slots: {id: "a"}, effects: []}
```

**Fix**: Write a value in `given`. In `expect`, let the wildcard stand for a whole value.

## E0712 `episode-mock-invalid` {#e0712}

A mock of an `episode-test` is none of `from-log`, `ignore`, `ok(value)` and `err(value)`.

```kumiki invalid E0712
effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/note", decode: Decoder.Text}

test replay =
    episode-test
        load   = "session.jsonl"
        mocks  = {load: "from-log"}
        expect = {slots-equal: from-log}
```

**Fix**: Write one of these [four forms](../testing/episode-test.md#mocks), without quotes.

## E0713 `test-shape-invalid` {#e0713}

A part of a test has another form than that [kind of test](../testing/tests.md) reads, such as `effects` that is not a list, or a mock that is not one of its [forms](../testing/reducer-test.md#mocks). `stream(…)` is only for an effect whose `out` is a `Stream`.

```kumiki invalid E0713
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= count := count + 1

test adds =
    reducer-test add
        given  = {slots: {count: 0}, event: {type: ui.click, target: AddBtn}}
        expect = {slots: {count: 1}, effects: {}}
```

**Fix**: Write the form that the message gives: `effects: []`.

## E0714 `test-section-unknown` {#e0714}

`given` or `expect` has a name that this kind of test does not use.

```kumiki invalid E0714
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= count := count + 1

test adds =
    reducer-test add
        given  = {slot: {count: 1}, event: {type: ui.click, target: AddBtn}}
        expect = {slots: {count: 1}, effects: []}
```

**Fix**: Correct the spelling: `slots`. The names for each kind are in [Tests](../testing/tests.md#syntax).

## E0715 `for-all-no-generator` {#e0715}

Values of the type of a [`for-all`](../testing/property-test.md#generate) cannot be made, because the type contains a `File`, an `EffectId`, or a type that never ends.

```kumiki invalid E0715
slot files : List(File) = []

tile ClearBtn = button(text="Clear")

reducer clear on=ui.click(ClearBtn) do= files := []

test clears =
    property-test
        for-all   = {before: List(File)}
        given     = {slots: {files: before}, event: {type: ui.click, target: ClearBtn}}
        invariant = run-reducer(clear).slots.files.length == 0
```

**Fix**: Use a type that holds only the parts the property needs, such as `{name: Text, size: Int}`.

## E0716 `test-event-mismatch` {#e0716}

The `type`, the `target` or the `key` of `given.event` is not what the `reducer` waits for.

```kumiki invalid E0716
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= count := count + 1

test adds =
    reducer-test add
        given  = {slots: {count: 0}, event: {type: ui.change, target: AddBtn}}
        expect = {slots: {count: 1}, effects: []}
```

**Fix**: Write [the event of the `reducer`](../testing/tests.md#event): `ui.click`.

## E0717 `test-expect-conflict` {#e0717}

`expect` has `slots` or `effects` next to `panic`. A `reducer` that panics changes nothing, so there is nothing to compare.

```kumiki invalid E0717
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= panic("full")

test full =
    reducer-test add
        given  = {slots: {count: 0}, event: {type: ui.click, target: AddBtn}}
        expect = {panic: "full", slots: {count: 0}}
```

**Fix**: Write only [`panic`](../testing/reducer-test.md#panic), or remove it.

## E0718 `test-expects-nothing` {#e0718}

An expectation that always holds: `no-panics` or `no-errors` other than `true`, or `panic: ""`.

```kumiki invalid E0718
test replay =
    episode-test
        load   = "session.jsonl"
        mocks  = {}
        expect = {slots-equal: from-log, no-panics: false}
```

**Fix**: Write `no-panics: true`, or leave it out. Write a part of the message in `panic`.

## W0221 `test-verifies-nothing` {#w0221}

The `expect` of an `episode-test` compares nothing.

```kumiki invalid W0221
test replay =
    episode-test
        load   = "session.jsonl"
        mocks  = {}
        expect = {}
```

**Fix**: Write [`slots-equal: from-log`](../testing/episode-test.md#expect), `no-panics: true` or `no-errors: true`.
