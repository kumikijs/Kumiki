# 5.1 `bind` {#bind}

`bind` ties an input element to a `slot`. The element shows the value of the `slot`, and what the user enters becomes the value of the `slot`.

```kumiki fragment
slot draft : Text where len-lt(280) = ""

tile Compose = column(
    textarea(bind=draft, rows=3, aria-label="Body"),
    text(draft.length.show + " / 280"),
    button(text="Post", disabled=draft.is-empty))
```

A page that is opened again shows the values its slots start with. What was typed before is not put back, also when the user comes back with the Back button. To keep it, [store the `slot`](../http/storage.md).

## 5.1.1 Targets {#targets}

`bind` takes a `slot` or a place inside one.

| Form | Target |
|---|---|
| `bind=name` | the `slot` itself |
| `bind=form.email` | a field of a record |
| `bind=items[i].title` | a field of the element at position `i` of a `List`, or at the key `i` of a `Map` |
| `bind=draft.get.title` | a field of what is in the `Some` of an `Option` or the `Ok` of a `Result` |

They are the places that the left side of an [assignment](../language/reducers.md#assignment) takes.

- A value such as the variable of a `for` or the argument `$1` of a `tile` cannot be a target ([E0229](../errors/forms.md#e0229)). To edit the rows of a list, write the place from the `slot` by the key of a `Map`.
- A call of a method in the place makes it no target ([E0602](../errors/reducers.md#e0602)).
- When `items[i]` has no element, the app [panics](../lifecycle/errors.md#panic), as it does for a read.

```kumiki fragment
type Todo = {text: Text}

slot todos : Map(Text, Todo) = {"a": {text: "Buy milk"}}

tile Todos = column(
    for id in todos.keys
        input(bind=todos[id].text, aria-label="Text") {key: id})
```

## 5.1.2 Elements and Types {#types}

| Element | Types it can be tied to |
|---|---|
| `input` | depends on `type` ([next table](#input-types)) |
| `textarea`, `editable` | `Text` |
| `check`, `switch` | `Bool` |
| `radio` | the type of its `value` |
| `select` | the type of the `value` of its `options` |
| `slider` | `Int`, `Float`. With an `Int`, `min` and `step` are `Int` as well |

### The `type` of an `input` {#input-types}

| `type` | `Text` | `Int`, `Float` | `Time` |
|---|---|---|---|
| `text` (the default), `email`, `password`, `url`, `search`, `tel`, `time`, `month`, `week`, `color` | yes | no | no |
| `number` | yes | yes | no |
| `date`, `datetime-local` | yes | no | yes |

- Another type is [E0226](../errors/forms.md#e0226), or [E0201](../errors/types.md#e0201) on a `check`, `switch`, `radio` or `select`.
- On an element that takes no `bind`, or on the call of a `tile`, it is [E0243](../errors/forms.md#e0243). When a `tile` wraps the element, write `bind` on the element in its body.

### An Input That May Be Empty {#optional}

An `input` can be tied to an `Option` of an `Int`, a `Float` or a `Time`. An empty field is `None`, and any other is `Some` of what it shows.

```kumiki fragment
slot age : Option(Int where between(0, 120)) = None
slot due : Option(Time)                      = None

tile Task = column(
    input(bind=age, type="number", aria-label="Age"),
    error(field=age),
    input(bind=due, type="date", aria-label="Due"))
```

- The `type` is the one in the table for the type in the `Option`.
- Any other `Option` cannot be tied as a whole. Show the element only while there is a value, and tie it with `.get`: `when(nick.is-some, input(bind=nick.get))`.

## 5.1.3 Refused Values {#refused}

These values do not get into the `slot`, which keeps the last value it accepted.

| Input | Example |
|---|---|
| a value that breaks a [condition](../language/types.md#refinement) of the type | 280 characters or more in a `Text where len-lt(280)` |
| text that cannot be read as the type | `1.5` or an empty text in an `Int` |

- The field keeps the text that was entered.
- [`error(field=…)`](./validation.md#error) gives the reason for the value the field still shows.
- As an exception, the initial value of the `slot` is accepted even when it breaks the conditions of the type. A field that started as `""` can be emptied again.
- When a `reducer` assigns another value to the same place, the field takes that value. A word that an input method is composing stays in the field until it is composed.

## 5.1.4 Input Without `bind` {#one-way}

With an expression in `value`, the element shows that value and writes to no `slot`. A `reducer` on a [UI event](../stdlib/events.md) receives the input. Use this when a `reducer` decides whether to accept the input.

```kumiki fragment
slot toppings : Set(Text) = {}

tile Topping in=Text = check(value=toppings.has($1), label=$1) {name: $1}
tile Menu = column(Topping("cheese"), Topping("egg"), Topping("seaweed"))

reducer pick
    on=ui.change(Topping)
    do= if toppings.has($el.name) || toppings.size < 2
            then toppings := toppings.toggle($el.name)
            else ()
```

| Element | Prop that gives the value | When it shows `value` again |
|---|---|---|
| `check`, `switch`, `select` | `value` | after every change |
| `radio` | `selected`. `value` is what it stands for when chosen | after every change |
| `slider` | `value` | after every change, or when a drag ends |
| `input`, `textarea` | `value` | after every input with a `reducer` on `ui.input`, and otherwise when the field is left |
| `editable` | `text` | the same |

A `value` beside a `bind` (for a `radio`, a `selected`) is not used ([W0216](../errors/forms.md#w0216)).
