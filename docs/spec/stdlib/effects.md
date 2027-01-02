# 2.10 Standard Effects {#effects}

A standard effect is an [`effect`](../language/effects.md) that can be emitted without defining it. [`caps`](../language/app.md#caps) of the `app` must list its capability ([E0301](../errors/effects.md#e0301) otherwise).

| Effect | Capability | What it does |
|---|---|---|
| `navigate` | `nav.push` | Moves to another page ([`navigate`](../routing/navigation.md#navigate)) |
| `navigate-replace` | `nav.replace` | Moves without leaving the current page in the history ([`navigate`](../routing/navigation.md#navigate)) |
| `navigate-back` | `nav.back` | Goes back to the last page ([`navigate`](../routing/navigation.md#navigate)) |
| [`toast`](#toast) | `notification.show` | Shows a short notice |
| [`confirm`](#confirm) | `notification.show` | Asks a question to be answered with yes or no |
| [`log`](#log) | `log.write` | Writes to the console |
| [`scroll-to`](#scroll-to) | none | Scrolls the page |

```kumiki fragment
slot saved : Bool = false

tile SaveBtn = button(text="Save")

reducer save
    on=ui.click(SaveBtn)
    do= saved := true
        emit toast({kind: "success", text: "Saved"})
```

- The argument is one record. Only the fields that the tables call optional may be left out ([E0214](../errors/types.md#e0214) for any other).
- The result is `Unit`. The value of an `.err` is `{message: Text}`.
- They take no `policy` and no `retry`. For those, define an [`effect` on the same capability](./capabilities.md#requests).

## 2.10.1 `toast` {#toast}

Shows a notice at the bottom right of the screen. Several of them stack.

| Field | Type | Optional | Meaning |
|---|---|---|---|
| `kind` | `Text` | no | `"info"`, `"success"`, `"warn"` or `"error"` |
| `text` | `Text` | no | The text of the notice |
| `duration` | `Option(Duration)` | yes | How long it stays. Left out, `kind` decides. `Some(Duration.ms(0))` keeps it until it is closed |
| `dismiss` | `Text` | yes | The name of the button that closes it. Left out, `"Dismiss"` |

| `kind` | How long it stays by default |
|---|---|
| `"info"`, `"success"` | 3 seconds |
| `"warn"` | 5 seconds |
| `"error"` | until it is closed |

The user closes a notice with its button, or with Escape while the button has the focus.

## 2.10.2 `confirm` {#confirm}

Shows a dialog with a question, and runs one of two reducers by the answer. The dialog follows the [theme](../style/theme.md) of the app.

| Field | Type | Optional | Meaning |
|---|---|---|---|
| `title` | `Text` | no | The heading |
| `message` | `Text` | yes | The explanation |
| `yes` | `Text` | yes | The text of the button for yes. Left out, `"Yes"` |
| `no` | `Text` | yes | The text of the button for no. Left out, `"No"` |
| `value` | any type | yes | A value for the reducer of the answer |
| `onYes` | the name of a `reducer` | no | Runs when the answer is yes |
| `onNo` | the name of a `reducer` | no | Runs when the answer is no |

```kumiki fragment
slot files : List(Text) = ["notes.txt", "draft.md"]

tile DeleteBtn in=Text = button(text="Delete " + $1) {file: $1}

reducer ask
    on=ui.click(DeleteBtn)
    do= emit confirm({title:   "Delete " + $el.file + "?",
                      message: "This cannot be undone.",
                      yes:     "Delete",
                      no:      "Keep",
                      value:   $el.file,
                      onYes:   delete,
                      onNo:    keep})

reducer delete on=confirm.answer(file) do= files := files.filter($1 != file)
reducer keep   on=confirm.answer       do= ()
```

- `on=confirm.answer` is the event of a reducer that the answer runs. The name in its parentheses is the `value` of the `confirm`, and has its type. Without a name, the parentheses may be left out.
- A `confirm` that names a reducer reading the value must have a `value` ([E0214](../errors/types.md#e0214)). Every `confirm` that names the same reducer must give a value of the same type ([E0201](../errors/types.md#e0201)).
- A reducer on `confirm.answer` that no `confirm` names is the warning [W0242](../errors/reducers.md#w0242).
- `onYes` and `onNo` can also name a reducer on another event. It cannot read the values of that event then ([E0245](../errors/reducers.md#e0245)).
- The button for no has the focus as the dialog opens. Escape answers no.

## 2.10.3 `log` {#log}

Writes to the console of the browser.

| Field | Type | Optional | Meaning |
|---|---|---|---|
| `level` | `Text` | no | A text that says how important it is, such as `"info"` or `"error"` |
| `message` | `Text` | no | The text to write |
| `data` | `Map(Text, Text)` | no | Values to write with it, or `{}` |

## 2.10.4 `scroll-to` {#scroll-to}

Scrolls the page to a position.

| Field | Type | Optional | Meaning |
|---|---|---|---|
| `x` | `Int` | no | The distance from the left end, in px |
| `y` | `Int` | no | The distance from the top, in px |
