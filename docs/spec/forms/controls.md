# 5.2 Input Elements {#controls}

This section defines the elements that receive what the user does, and their props. How values are passed is in [`bind`](./binding.md), and the events are in [UI events](../stdlib/events.md).

```kumiki fragment
type Size = Small | Medium | Large

slot name    : Text = ""
slot size    : Size = Medium
slot gift    : Bool = false
slot amount  : Int  = 1
slot country : Text = "jp"

tile Order = column(
    label(text="Name", for="name"),
    input(bind=name) {id: "name", auto-complete: "name"},
    fieldset(
        radio(group="size", bind=size, value=Small, label="Small"),
        radio(group="size", bind=size, value=Medium, label="Medium"),
        radio(group="size", bind=size, value=Large, label="Large")) {legend: "Size"},
    check(bind=gift, label="Wrap as a gift"),
    slider(bind=amount, min=1, max=10, aria-label="Amount"),
    select(bind=country, options=[{label: "Japan", value: "jp"}, {label: "Other", value: "other"}]) {aria-label: "Country"})
```

## 5.2.1 Common Props {#common}

| Props | Type | Elements | Meaning |
|---|---|---|---|
| `bind` | a place in a `slot` | all but `button` | [Ties the element to a `slot`](./binding.md) |
| `value` | depends on the element | all but `button` `editable` | [The value without a `bind`](./binding.md#one-way) |
| `disabled` | `Bool` | all | While `true`, the element cannot be used |
| `readonly` | `Bool` | all but `button` `select` | While `true`, the value cannot be changed. The element can still have the focus |
| `required` | `Bool` | `input` `textarea` `select` `check` `radio` `switch` | [Makes the input required](./form.md#required) |
| `placeholder` | `Text` | `input` `textarea` `select` | The text to show while it is empty |
| `auto-focus` | `Bool` | all | [Takes the focus when it appears](#auto-focus) |
| `auto-complete` | `Text` | all but `button` `editable` | What the browser may fill in, a value of the HTML `autocomplete` |
| `id` | `Text` | all | The name a [`label`](#label) refers to |

A record in `disabled` is the [style of the disabled state](../style/props.md#states).

## 5.2.2 `button` {#button}

| Props | Type | Meaning |
|---|---|---|
| `text` | `Text` | The text of the button |
| `type` | `"submit"` `"button"` `"reset"` | What it does in a form. `"submit"` when left out. Any other value is [E0201](../errors/types.md#e0201) |
| `loading` | `Bool` | While `true`, it shows a spinner and cannot be used |
| `variant` | `Text` | The `data-kumiki-variant` attribute, for the CSS of the page to tell looks apart |

- A button in a form submits the form unless it has a `type`. Write `type="button"` on a button that does not.
- `"reset"` puts back only what the fields show. The values of the slots do not change, so [assign in a `reducer`](./form.md#clear) to clear a form.

## 5.2.3 `input` {#input}

The `type` decides the kind of an `input`.

| `type` | For |
|---|---|
| `"text"` (the default), `"search"`, `"email"`, `"url"`, `"tel"`, `"password"` | one line of text |
| `"number"` | a number |
| `"date"`, `"datetime-local"`, `"time"`, `"month"`, `"week"` | dates and times |
| `"color"` | a color |
| `"file"` | [files](#file) |

| Props | For the `type` | Meaning |
|---|---|---|
| `min`, `max` | `number`, dates and times | The least and the greatest value |
| `step` | `number`, dates and times | The step between values |
| `pattern` | one line of text | A regular expression the value has to match |
| `accept` | `file` | The kinds of file that can be chosen, such as `"image/*"` |
| `multiple` | `file` | `true` allows several files |

- `min`, `max`, `step` and `pattern` are checked by the browser [as the form is submitted](./form.md#submit). A value outside the range still gets into the `slot`. Write a condition that the `slot` always keeps as a [refined type](../language/types.md#refinement).
- `min` and `max` also take a `Time` with `date` and `datetime-local`.
- `accept` and `multiple` with another `type` are [E0206](../errors/forms.md#e0206).

## 5.2.4 `textarea` and `editable` {#textarea}

| Element | What it is | Props |
|---|---|---|
| `textarea` | a field of several lines | `rows` (how many lines show) |
| `editable` | text that looks like the text around it and can be edited | `text` (the value without a `bind`) |

The value of both is a `Text` in which a line break is `"\n"`. What is pasted into an `editable` loses its formatting. Both are read aloud as a field of several lines.

To send a message with Enter, [name the key](../stdlib/events.md#keys) in the event. Shift+Enter still breaks the line.

```kumiki fragment
slot draft : Text       = ""
slot sent  : List(Text) = []

tile Message = textarea(bind=draft, rows=3, aria-label="Message")

reducer send
    on=ui.key(Message, "Enter")
    do= if not draft.trim.is-empty then {
          sent := sent.push(draft)
          draft := ""
        }
```

## 5.2.5 `check` and `switch` {#check}

Both switch between on and off. A `check` is a box to tick. A `switch` is a thumb that slides along a track, and it is read aloud as a switch.

| Props | Type | Meaning |
|---|---|---|
| `label` | any | The text beside it, which is the [`show`](../stdlib/values.md#show) of the value |

## 5.2.6 `radio` {#radio}

One `radio` of each group can be chosen. The ones with the same `group`, or without it the same `bind`, are one group. Tab stops once at a group, and the arrow keys move in it. A page that shows such a group twice, as in a layout for each width, shows the choice in both.

| Props | Type | Meaning |
|---|---|---|
| `group` | `Text` | The name of the group. It can be left out with a `bind` |
| `value` | the type of the `bind` | What goes into the `slot` when it is chosen. Required with a `bind` ([E0225](../errors/forms.md#e0225)) |
| `selected` | `Bool` | Whether it is chosen, without a `bind` |
| `label` | any | The text beside it |

`name` is another name for `group`. With both, `group` is used ([W0217](../errors/forms.md#w0217)).

## 5.2.7 `select` {#select}

| Props | Type | Meaning |
|---|---|---|
| `options` | `List({label: Text, value: type})` | The choices. `label` is shown, and `value` goes into the `slot` when it is chosen |
| `placeholder` | `Text` | The text to show when no choice has the current value |

- A `value` may be of a union type.
- When no choice has the current value, a `select` without a `placeholder` is blank. Any choice can then be made, the first one too.
- A `slot` that starts with the `value` of no choice, and no `placeholder`, is the warning [W0240](../errors/forms.md#w0240).

## 5.2.8 `slider` {#slider}

| Props | Type | Meaning |
|---|---|---|
| `min`, `max` | `Int` or `Float` | The range, 0 and 100 when left out |
| `step` | `Int` or `Float` | The step, 1 when left out |

## 5.2.9 `label` and `fieldset` {#label}

Every input element needs a name that can be read aloud.

| How | When |
|---|---|
| `label(text="Name", for="name")` | The name shows outside the field, and a click on it moves the focus there. `for` is the `id` of the field |
| `label="…"` | The name shows beside a `check`, `switch` or `radio` |
| `aria-label: "…"` | The name does not show |

A `fieldset` holds inputs that belong together, and its `legend` is the name of the group.

## 5.2.10 Files {#file}

The files chosen in `input(type="file")` arrive in `$event.files` of `ui.change`. It takes no `bind` ([E0205](../errors/forms.md#e0205)).

```kumiki fragment
slot avatar : Option(File) = None

effect upload
    cap         = http.post
    in          = File
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/avatar", body: Multipart({file: FileV($1)}), decode: Decoder.None}

tile Picker  = input(type="file", accept="image/*", aria-label="Picture")
tile SendBtn = button(text="Send", type="button")
tile Avatar  = column(
    Picker,
    when(avatar.is-some, image(src=file-url(avatar.get), alt="The chosen picture")),
    SendBtn)

reducer pick
    on=ui.change(Picker)
    do= avatar := $event.files.head

reducer send
    on=ui.click(SendBtn)
    do= match avatar with
            | Some(file) -> emit upload(file)
            | None       -> ()

reducer sent   on=upload.ok(_, _)  do= avatar := None
reducer unsent on=upload.err(_, _) do= emit toast({kind: "error", text: "Could not send it"})
```

- A [`File`](../stdlib/types.md#file) is a value with a name, a size and a type.
- [`file-url`](../stdlib/functions.md) turns a `File` into a URL for the `src` of an `image`.
- A file is sent in a [`Multipart`](../http/requests.md#body).

## 5.2.11 `auto-focus` {#auto-focus}

An element with `auto-focus=true` takes the focus once each time one of these happens.

- It appears as the app starts, the route changes, or a `when`, `if` or `match` turns to it.
- The `modal`, `drawer` or `popover` it is in opens.
- Its `auto-focus` turns `true`, or the `hidden` of an element it is in turns `false`.

When several appear together, the one written first takes it.

Besides the input elements, a `link`, a `details`, a `video` and any element with a [`tab-stop`](../lifecycle/accessibility.md#keyboard) take `auto-focus`.
