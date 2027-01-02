# 2.8 UI Events {#events}

A UI event happens when the user acts on an element. A `reducer` takes it with [`on=ui.…`](../language/reducers.md#triggers), or as an [event handler](../language/tiles.md#handlers) of the element.

## 2.8.1 Kinds of Events {#kinds}

| Event | Handler | Happens when | Elements |
|---|---|---|---|
| `ui.click` | `onClick` | it is pressed | `button` `check` `switch` `radio` |
| `ui.submit` | `onSubmit` | the form is [submitted](../forms/form.md#submit) | `form` |
| `ui.input` | `onInput` | the text changes, each time | `input` `textarea` `editable` |
| `ui.change` | `onChange` | a value is settled. For text, when Enter is pressed or the focus leaves | `input` `textarea` `select` `check` `radio` `switch` `slider` |
| `ui.key` | `onKeyDown` | a key is pressed in the element that has the focus | `button` `link` `video` `input` `textarea` `editable` `select` `slider` `check` `radio` `switch` |
| `ui.focus` | `onFocus` | the focus enters | `button` `link` `video` `input` `textarea` `editable` `select` `slider` |
| `ui.blur` | `onBlur` | the focus leaves | the same as `ui.focus` |
| `ui.hover` | `onMouseEnter` | the pointer enters | every element |

- Naming an element that never raises the event is the warning [W0212](../errors/reducers.md#w0212) for `on=` and [W0213](../errors/tiles.md#w0213) for a handler.
- Pressing a `link` does not raise `ui.click`. Take the move to another page with the [events of a route](../routing/events.md).
- A key pressed while an input method composes a word, and the Enter that confirms it, do not raise `ui.key`.
- An element that goes away or moves as the page is updated raises no `ui.focus`, `ui.blur` or `ui.change`. Only what the user does raises them.

This sends on the Enter key.

```kumiki fragment
slot draft : Text       = ""
slot sent  : List(Text) = []

tile Message = input(bind=draft, placeholder="Message")

reducer send
    on=ui.key(Message)
    do= if $event.key == "Enter" && draft != "" then {
          sent := sent.push(draft)
          draft := ""
        }
```

## 2.8.2 Values of an Event {#payload}

A reducer reads from `$event` one record of these values. `$el` is the same record.

- The data [props](../language/tiles.md#props) of the element the event happened on, such as the `todoId` of `{todoId: id}`
- The fields below, which depend on the event

| Event | Element | Field | Type | Value |
|---|---|---|---|---|
| `ui.input` | `input` `textarea` `editable` | `value` | `Text` | The text being typed |
| `ui.change` | `input` `textarea` | `value` | `Text` | The text typed. A `Text` even with `type="number"` |
| `ui.change` | `input(type="file")` | `files` | `List(File)` | The [files](./types.md#file) picked |
| `ui.change` | `select` | `value` | the type of the `value` of its options | The `value` of the option chosen |
| `ui.change` | `slider` | `value` | `Int`, or `Float` when `min` or `step` is one | The number chosen |
| `ui.change` | `check` `switch` `radio` | `checked` | `Bool` | `true` when it is chosen |
| `ui.key` | all | `key` | `Text` | The name of the key, such as `"Enter"`, `"Escape"` or `"a"` |
| `ui.key` | all | `code` | `Text` | The place of the key, such as `"KeyA"` |

A field is used instead of a data prop of the same name. Reading a field that is not there is [E0108](../errors/expressions.md#e0108).

```kumiki fragment
slot quantities : Map(Text, Int) = {}

tile Quantity in=Text = select(options=[{label: "1 piece", value: 1}, {label: "2 pieces", value: 2}]) {itemId: $1}

reducer choose
    on=ui.change(Quantity)
    do= quantities[$event.itemId] := $event.value
```

On the keyboard of a phone, the `key` of `ui.key` may be `"Unidentified"`. Read what was typed with `ui.input`.
