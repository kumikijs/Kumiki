# 11.5 `slot` と `reducer` {#reducers}

[`slot`](../language/slots.md) と [`reducer`](../language/reducers.md) に関するエラーです。

## E0102 `undef-reducer` {#e0102}

この名前の `reducer` がありません。名前は、`onClick` のような[イベントハンドラ](../language/tiles.md#handlers)、[`link`](../routing/navigation.md#prefetch) の `prefetch`、`app` の [`http`](../http/configuration.md#status-handlers) に書かれています。

```kumiki invalid E0102
slot count : Int = 0

tile AddBtn = button(text="+", onClick=ad)

reducer add on=ui.click(AddBtn) do= count := count + 1
```

**直し方**: 綴りを直すか、`reducer` を定義します。`on-5xx` に書けるのは `reducer` だけです。その応答の後にリクエストを送り直すには、`effect` に [`retry`](../language/effects.md#retry) を書きます。

## E0106 `undef-timer` {#e0106}

`stop-timer` に書いた名前の [`timer`](../lifecycle/events.md#timer) がありません。

```kumiki invalid E0106
slot left : Int = 10

reducer tick
    on=timer(1s, name=clock)
    do= left := left - 1
        if left <= 0 then stop-timer(clok) else ()
```

**直し方**: `timer` の `name=` に書いた名前を使います。

## E0115 `reserved-slot-name` {#e0115}

`slot` に `route` という名前が付いています。`route` は[現在のルート](../routing/routes.md#route)の名前です。

```kumiki invalid E0115
slot route : Text = "home"
```

**直し方**: 別の名前にします。

## E0121 `reserved-bind-name` {#e0121}

`effect` の結果に、`$el`、`$event`、`$route` という名前を付けています。

```kumiki invalid E0121
effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/note", decode: Decoder.Text}

slot note : Text = ""

reducer loaded on=load.ok($event, _) do= note := $event
```

**直し方**: `$note` のような別の名前にします。この 3 つは、[ほかのイベントの値](../language/reducers.md#payload)を表す名前です。

## E0123 `duplicate-effect-bind` {#e0123}

`effect` の結果と、`effect` に渡した値に、同じ名前が付いています。

```kumiki invalid E0123
effect load cap=http.get in=Text out=Result(Text, HttpError)
            map-request={url: "/api/{id}", params: {"id": $1}, decode: Decoder.Text}

slot note : Text = ""

reducer loaded on=load.ok($note, $note) do= note := $note
```

**直し方**: 違う名前を付けます。使わないほうには `_` と書きます。

## E0211 `undef-tile-in-selector` {#e0211}

`reducer` のイベントに書いた `tile` がありません。

```kumiki invalid E0211
slot saved : Bool = false

tile SaveBtn = button(text="Save")

reducer save on=ui.click(SaveButton) do= saved := true
```

**直し方**: プログラムで定義した `tile` の名前を書きます。その中の要素 1 つを指すときは、[`Toolbar#save`](../language/reducers.md#selectors) のように `#` の後に `id` を書きます。

## E0212 `selector-id-mismatch` {#e0212}

[`Tile#id`](../language/reducers.md#selectors) に書いた `id` が、`tile` のどの要素にもありません。[`--strict-selector-id`](../tools/cli.md#check) を付けたときに報告されます。

```kumiki invalid E0212
slot saved : Bool = false

tile Tools = row(button(text="Save", id="save"), button(text="Close", id="close"))

reducer save on=ui.click(Tools#svae) do= saved := true
```

**直し方**: その `tile` の要素にある `id` を書きます。

## W0212 `ui-event-tile-mismatch` {#w0212}

`tile` のどの要素でもこのイベントが起きないので、`reducer` は決して実行されません。イベントごとの要素は [UI イベント](../stdlib/events.md#kinds)の表にあります。

```kumiki invalid W0212
slot opened : Bool = false

tile Card = card(text("Details"))

reducer open on=ui.click(Card) do= opened := true
```

**直し方**: `button` のように、そのイベントが起きる要素を `tile` に入れるか、別の `tile` のイベントを待ちます。

## E0245 `event-bind-out-of-scope` {#e0245}

`reducer` が `$el`、`$event`、または `on=` の括弧の中の名前を読んでいますが、それを渡さないものから実行されます。`$el` と `$event` があるのは UI イベントです。[`app.error`](../lifecycle/errors.md#app-error) と [`route.error`](../lifecycle/errors.md#route-error) には `$event` だけがあります。`on=load.ok($label)` の `$label` のような名前の値は、イベントハンドラや `confirm` から実行されると渡されません。

```kumiki invalid E0245
slot label : Text = ""

effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/label", decode: Decoder.Text}

reducer loaded on=load.ok(_, _) do= label := $event.value
```

**直し方**: `on=load.ok($label, _)`、`on=app.http-401($error, $effect)` のように、イベントの値に `on=` で名前を付けます。複数のものから実行される `reducer` では、代わりに `slot` を読むか、`reducer` を分けます。

## W0242 `answer-never-asked` {#w0242}

[`confirm.answer`](../stdlib/effects.md#confirm) の `reducer` を、どの `confirm` も `onYes` や `onNo` に指定していません。この `reducer` は決して実行されません。

```kumiki invalid W0242
slot files : List(Text) = ["a.txt"]

reducer delete on=confirm.answer do= files := []
```

**直し方**: `emit confirm({title: "削除しますか", onYes: delete, onNo: keep})` のように、`confirm` に指定します。使わない `reducer` なら消します。

## E0251 `unknown-key` {#e0251}

`ui.key` に指定したキーがありません。または、[書き方](../stdlib/events.md#keys)が違います。

```kumiki invalid E0251
slot saved : Bool = false

tile Editor = textarea(aria-label="Text")

reducer save on=ui.key(Editor, "Ctrl+S") do= saved := true
```

**直し方**: `"ctrl+s"` のように、メッセージに示されたキーを書きます。Apple の端末で Command+S になる Ctrl+S は、`"mod+s"` と書きます。

## E0304 `derived-slot` {#e0304}

`slot` の初期値が、ほかの `slot` や `route` を読んでいます。または、[`effect` が実行中かどうか](../language/effects.md#running)を調べています。

```kumiki invalid E0304
slot price : Float = 100.0
slot total : Float = price * 1.1
```

**直し方**: 値を使う場所で、[`fn`](../language/functions.md) を使って計算します。ルートから決まる値は、[`route.enter`](../routing/events.md) の `reducer` で代入します。

## E0601 `duplicate-write` {#e0601}

`reducer` が、同じ場所に 2 回書き込んでいます。

```kumiki invalid E0601
slot count : Int = 0

tile AddBtn = button(text="+2")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
        count := count + 1
```

**直し方**: 必要なら `let` を使って先に値を計算し、[1 回だけ書き込みます](../language/reducers.md#single-write)。

## E0602 `unassignable-member` {#e0602}

`:=` の左辺が、書き込める場所ではありません。`.length` のようなメソッドや、`List` でも `Map` でもないものに付けた `[ ]` が書かれています。

```kumiki invalid E0602
slot title : Text = "Draft"

tile CutBtn = button(text="Cut")

reducer cut on=ui.click(CutBtn) do= title.length := 3
```

**直し方**: [代入できる場所](../language/reducers.md#assignment)を左辺に書き、新しい値を右辺で計算します。この例では `title := title.slice(0, 3)` です。`Set` なら `tags := tags.add("new")` と書きます。

## W0239 `misleading-layout` {#w0239}

文が、上の `if`、`for`、`match` と同じ桁か、それより左から始まっているのに、その一部になっています。上の本体に `{ }` がなく、後ろの行の文まで本体に入るためです。外側の `if` に合わせて書いた `else` も、同じように内側の `if` のものになります。

```kumiki invalid W0239
slot count : Int  = 5
slot saved : Bool = false

tile SaveBtn = button(text="Save")

reducer save
    on=ui.click(SaveBtn)
    do= if count > 100 then count := 0
        saved := true
```

**直し方**: 本体を [`{ }`](../language/reducers.md#statements) で囲みます。[`kumiki fix app.kumiki W0239`](../tools/fix.md#codes) が書き込みます。本体に入れたままにするときは、`if` より深く字下げします。
