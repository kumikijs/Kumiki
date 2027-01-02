# 11.11 `test` {#tests}

[`test`](../testing/tests.md) に関するエラーです。

## E0109 `test-wildcard-misuse` {#e0109}

`<any-id>` や `<slots.X>` が、`reducer-test` の `expect` の外に書かれています。または、`expect` の中の、[全体で比べられるもの](../testing/reducer-test.md#wildcards)の内側に書かれています。

```kumiki invalid E0109
slot id : Text = ""

tile NewBtn = button(text="New")

reducer new on=ui.click(NewBtn) do= id := "a"

test new-id =
    reducer-test new
        given  = {slots: {id: <any-id>}, event: {type: ui.click, target: NewBtn}}
        expect = {slots: {id: "a"}, effects: []}
```

**直し方**: `given` には値を書きます。`expect` では、ワイルドカードを 1 つの値の全体として書きます。

## E0712 `episode-mock-invalid` {#e0712}

`episode-test` のモックが、`from-log`、`ignore`、`ok(値)`、`err(値)` のどれでもありません。

```kumiki invalid E0712
effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/note", decode: Decoder.Text}

test replay =
    episode-test
        load   = "session.jsonl"
        mocks  = {load: "from-log"}
        expect = {slots-equal: from-log}
```

**直し方**: [4 つの書き方](../testing/episode-test.md#mocks)のどれかを、引用符なしで書きます。

## E0713 `test-shape-invalid` {#e0713}

テストの一部が、その[種類のテスト](../testing/tests.md)で使える形ではありません。リストではない `effects` や、[決まった形](../testing/reducer-test.md#mocks)でないモックなどです。`stream(…)` は、`out` が `Stream` の `effect` にだけ書けます。

```kumiki invalid E0713
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= count := count + 1

test adds =
    reducer-test add
        given  = {slots: {count: 0}, event: {type: ui.click, target: AddBtn}}
        expect = {slots: {count: 1}, effects: {}}
```

**直し方**: `effects: []` のように、メッセージに示された形で書きます。

## E0714 `test-section-unknown` {#e0714}

`given` や `expect` に、この種類のテストでは使わない名前があります。

```kumiki invalid E0714
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= count := count + 1

test adds =
    reducer-test add
        given  = {slot: {count: 1}, event: {type: ui.click, target: AddBtn}}
        expect = {slots: {count: 1}, effects: []}
```

**直し方**: `slots` のように綴りを直します。種類ごとの名前は[テスト](../testing/tests.md#syntax)にあります。

## E0715 `for-all-no-generator` {#e0715}

[`for-all`](../testing/property-test.md#generate) の型の値を作れません。型に `File`、`EffectId`、または終わりの無い型が含まれているためです。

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

**直し方**: `{name: Text, size: Int}` のように、性質を確かめるのに必要な部分だけを持つ型を使います。

## E0716 `test-event-mismatch` {#e0716}

`given.event` の `type`、`target`、`key` が、`reducer` の待つイベントと違います。

```kumiki invalid E0716
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= count := count + 1

test adds =
    reducer-test add
        given  = {slots: {count: 0}, event: {type: ui.change, target: AddBtn}}
        expect = {slots: {count: 1}, effects: []}
```

**直し方**: `ui.click` のように、[`reducer` の待つイベント](../testing/tests.md#event)を書きます。

## E0717 `test-expect-conflict` {#e0717}

`expect` で、`panic` と一緒に `slots` や `effects` を書いています。パニックになった `reducer` は何も変更しないので、比べるものがありません。

```kumiki invalid E0717
slot count : Int = 0

tile AddBtn = button(text="+")

reducer add on=ui.click(AddBtn) do= panic("full")

test full =
    reducer-test add
        given  = {slots: {count: 0}, event: {type: ui.click, target: AddBtn}}
        expect = {panic: "full", slots: {count: 0}}
```

**直し方**: [`panic`](../testing/reducer-test.md#panic) だけを書くか、`panic` を削除します。

## E0718 `test-expects-nothing` {#e0718}

常に成り立つ期待です。`true` ではない `no-panics` や `no-errors`、`panic: ""` が書かれています。

```kumiki invalid E0718
test replay =
    episode-test
        load   = "session.jsonl"
        mocks  = {}
        expect = {slots-equal: from-log, no-panics: false}
```

**直し方**: `no-panics: true` と書くか、書かないでおきます。`panic` にはメッセージの一部を書きます。

## W0221 `test-verifies-nothing` {#w0221}

`episode-test` の `expect` に、比べるものがありません。

```kumiki invalid W0221
test replay =
    episode-test
        load   = "session.jsonl"
        mocks  = {}
        expect = {}
```

**直し方**: [`slots-equal: from-log`](../testing/episode-test.md#expect)、`no-panics: true`、`no-errors: true` のどれかを書きます。
