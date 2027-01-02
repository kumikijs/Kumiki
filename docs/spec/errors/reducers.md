# 11.5 `slot` and `reducer` {#reducers}

Errors about [`slot`](../language/slots.md) and [`reducer`](../language/reducers.md) definitions.

## E0102 `undef-reducer` {#e0102}

A `reducer` of this name does not exist. The name is written in an [event handler](../language/tiles.md#handlers) such as `onClick`, in the `prefetch` of a [`link`](../routing/navigation.md#prefetch), or in the [`http`](../http/configuration.md#status-handlers) of the `app`.

```kumiki invalid E0102
slot count : Int = 0

tile AddBtn = button(text="+", onClick=ad)

reducer add on=ui.click(AddBtn) do= count := count + 1
```

**Fix**: Correct the spelling, or define the `reducer`. `on-5xx` takes only a `reducer`: to send a request again after such a response, write [`retry`](../language/effects.md#retry) in its `effect`.

## E0106 `undef-timer` {#e0106}

`stop-timer` names a [`timer`](../lifecycle/events.md#timer) that does not exist.

```kumiki invalid E0106
slot left : Int = 10

reducer tick
    on=timer(1s, name=clock)
    do= left := left - 1
        if left <= 0 then stop-timer(clok) else ()
```

**Fix**: Write the `name=` of a `timer`.

## E0115 `reserved-slot-name` {#e0115}

A `slot` is named `route`, which is the name of the [current route](../routing/routes.md#route).

```kumiki invalid E0115
slot route : Text = "home"
```

**Fix**: Choose another name.

## E0121 `reserved-bind-name` {#e0121}

The result of an effect is given the name `$el`, `$event` or `$route`.

```kumiki invalid E0121
effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/note", decode: Decoder.Text}

slot note : Text = ""

reducer loaded on=load.ok($event, _) do= note := $event
```

**Fix**: Choose another name, such as `$note`. Those three stand for [values of other events](../language/reducers.md#payload).

## E0123 `duplicate-effect-bind` {#e0123}

The result of an effect and the value it was given have the same name.

```kumiki invalid E0123
effect load cap=http.get in=Text out=Result(Text, HttpError)
            map-request={url: "/api/{id}", params: {"id": $1}, decode: Decoder.Text}

slot note : Text = ""

reducer loaded on=load.ok($note, $note) do= note := $note
```

**Fix**: Give them different names, and write `_` for one that is not used.

## E0211 `undef-tile-in-selector` {#e0211}

The event of a `reducer` names a `tile` that does not exist.

```kumiki invalid E0211
slot saved : Bool = false

tile SaveBtn = button(text="Save")

reducer save on=ui.click(SaveButton) do= saved := true
```

**Fix**: Write the name of a `tile` that the program defines. For one element in it, write its `id` after a `#`: [`Toolbar#save`](../language/reducers.md#selectors).

## E0212 `selector-id-mismatch` {#e0212}

[`Tile#id`](../language/reducers.md#selectors) names an `id` that no element of the `tile` has. It is reported with [`--strict-selector-id`](../tools/cli.md#check).

```kumiki invalid E0212
slot saved : Bool = false

tile Tools = row(button(text="Save", id="save"), button(text="Close", id="close"))

reducer save on=ui.click(Tools#svae) do= saved := true
```

**Fix**: Write the `id` of an element in that `tile`.

## W0212 `ui-event-tile-mismatch` {#w0212}

No element of the `tile` raises this event for a `reducer`, so the `reducer` never runs. [UI events](../stdlib/events.md#kinds) lists the elements that raise each event.

```kumiki invalid W0212
slot opened : Bool = false

tile Card = card(text("Details"))

reducer open on=ui.click(Card) do= opened := true
```

**Fix**: Put an element that raises the event into the `tile`, such as a `button`, or wait for the event of another `tile`.

## E0245 `event-bind-out-of-scope` {#e0245}

A `reducer` reads `$el`, `$event` or a name in the parentheses of its `on=`, and something that runs it does not provide it. `$el` and `$event` exist for UI events, and `$event` also for [`app.error`](../lifecycle/errors.md#app-error) and [`route.error`](../lifecycle/errors.md#route-error). The value of a name like `$label` in `on=load.ok($label)` is missing where an event handler or a `confirm` runs the `reducer`.

```kumiki invalid E0245
slot label : Text = ""

effect load cap=http.get in=Unit out=Result(Text, HttpError)
            map-request={url: "/api/label", decode: Decoder.Text}

reducer loaded on=load.ok(_, _) do= label := $event.value
```

**Fix**: Name the value of the event in `on=`: `on=load.ok($label, _)`, `on=app.http-401($error, $effect)`. A reducer that several things run needs to read a `slot` instead, or to be one for each of them.

## W0242 `answer-never-asked` {#w0242}

A `reducer` on [`confirm.answer`](../stdlib/effects.md#confirm) is named in the `onYes` or `onNo` of no `confirm`, so it never runs.

```kumiki invalid W0242
slot files : List(Text) = ["a.txt"]

reducer delete on=confirm.answer do= files := []
```

**Fix**: Name the `reducer` in a `confirm`: `emit confirm({title: "Delete?", onYes: delete, onNo: keep})`. Remove it if nothing needs it.

## E0251 `unknown-key` {#e0251}

`ui.key` names a key that does not exist or that is [written another way](../stdlib/events.md#keys).

```kumiki invalid E0251
slot saved : Bool = false

tile Editor = textarea(aria-label="Text")

reducer save on=ui.key(Editor, "Ctrl+S") do= saved := true
```

**Fix**: Write the key that the message gives, such as `"ctrl+s"`. Use `"mod+s"` for Ctrl+S that is Command+S on an Apple device.

## E0304 `derived-slot` {#e0304}

The initial value of a `slot` reads another `slot` or `route`, or asks [whether an `effect` is running](../language/effects.md#running).

```kumiki invalid E0304
slot price : Float = 100.0
slot total : Float = price * 1.1
```

**Fix**: Compute the value where it is used, with a [`fn`](../language/functions.md). To start from the route, assign in a reducer on [`route.enter`](../routing/events.md).

## E0601 `duplicate-write` {#e0601}

A `reducer` writes the same place twice.

```kumiki invalid E0601
slot count : Int = 0

tile AddBtn = button(text="+2")

reducer add
    on=ui.click(AddBtn)
    do= count := count + 1
        count := count + 1
```

**Fix**: Compute the value first, with `let` if needed, and [write once](../language/reducers.md#single-write).

## E0602 `unassignable-member` {#e0602}

The left side of `:=` is not a place that can be written: a method such as `.length`, or `[ ]` on something that is neither a `List` nor a `Map`.

```kumiki invalid E0602
slot title : Text = "Draft"

tile CutBtn = button(text="Cut")

reducer cut on=ui.click(CutBtn) do= title.length := 3
```

**Fix**: Write one of the [places that can be assigned](../language/reducers.md#assignment), and compute the new value on the right: `title := title.slice(0, 3)`. For a `Set`, write `tags := tags.add("new")`.

## W0239 `misleading-layout` {#w0239}

A statement starts on a line at or left of the `if`, `for` or `match` above it, but is still part of it. The body above has no `{ }`, so it takes the lines after it too. An `else` laid out for an outer `if` is taken the same way.

```kumiki invalid W0239
slot count : Int  = 5
slot saved : Bool = false

tile SaveBtn = button(text="Save")

reducer save
    on=ui.click(SaveBtn)
    do= if count > 100 then count := 0
        saved := true
```

**Fix**: Put the body in [`{ }`](../language/reducers.md#statements). [`kumiki fix app.kumiki W0239`](../tools/fix.md#codes) writes them. To keep the statement in the body, indent it deeper than the `if`.
