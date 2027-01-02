# Forms and Validation

Kumiki forms come in two styles: "bind individual inputs directly to a slot via `bind`," and "receive via `ui.submit` on a dedicated tile." The former is for reactive, incremental reflection; the latter is for transactional, committed submission.

Event selectors are **always written as tile names** (CSS attribute selectors are abolished). If you want to receive events directly on a built-in element (`form`, `input`, etc.), create a small tile that wraps that element.

---

## 5.1 Two-Way Binding of Individual Inputs

```kumiki fragment
slot draft : Text where len-lt(280) = ""

tile Compose = column(
                 textarea(bind=draft, placeholder="What's on your mind?") {rows: 3},
                 text(draft.length.show + "/280") {color: "muted"},
                 button(text="Post", onClick=post) {disabled: draft.is-empty})
```

- `bind=draft` two-way binds the slot `draft`
- User input updates the slot → the tile re-renders
- Type and refinement are **checked on each input**

A `bind=` target names the place the control writes back to: a slot, or a path into one whose steps are the ones an assignment writes through ([Language §1.6.3](./language.md#_1-6-3-lvalue-semantics)) — a field (`bind=form.email`), `.get` through the payload of an `Option` or a `Result` (`bind=draft.get.title`, drawn only while there is one), and an index (`bind=rows[i].title`). No other member is a step of one: `bind=count.show` names no place in the `Int` `count`, so it is [E0602](./errors.md#e0602-unassignable-member), as `count.show := v` is. Its root has to be a slot where the target is written, and not `route`, which only navigation moves ([Routing §3.3](./routing.md#_3-3-route-transitions)). A name a `for` binds, a name a `match` arm binds and a tile's input `$1` are values, not places — a local named like a slot hides the slot, as it does for any read — and a literal or any other expression names no place at all. Each is reported by `kumiki check` ([E0229](./errors.md#e0229-bind-target-not-slot)).

An index step names what it names on the left of `:=`: the element of a `List` at an `Int` position, the entry of a `Map` at a key. The control shows what the read `rows[i].title` reads and writes what `rows[i].title := v` writes, through the same setter, so the element is replaced in a new `List` of the same length and the other elements are left as they are. The key is any expression of the index's type — an `Int` for a `List`, the key type for a `Map`, or it is [E0201](./errors.md#e0201-type-mismatch) — read again on every render as a read of it is: when the slot `i` changes, the control shows and writes the element `i` then names. An index that names no element — a position outside the `List`, a key the `Map` does not hold — panics the render, as the read does ([Lifecycle §7.2.2](./lifecycle.md#_7-2-2-unexpected-errors-panic)). Nothing but a `Map` and a `List` has places to index (a `Set` has members, a record has fields), so `bind=form["email"]` on a record is [E0602](./errors.md#e0602-unassignable-member), as `form["email"] := v` is; so is a step written as a call, such as `bind=rows.get(0)`. On a `Set`, `bind=tags[x]` is the read's [E0232](./errors.md#e0232-index-into-set), since the control shows its target before it writes one. On a scalar, an `Option`, a `Result`, a `Tuple` or a union, `bind=n[0]` is the read's [E0238](./errors.md#e0238-unindexable-read) for the same reason. So is a key a record's read refuses: `bind=form["nope"]`, which names no field, is [E0108](./errors.md#e0108-undef-member), and `bind=form[0]`, which is no `Text`, E0238.

So a row is bound through the slot, not its loop variable: a `List` element by an index the page holds, such as a slot (`bind=rows[i].title`), and a `Map` entry by its key. A `for` over a Map's keys binds each entry where it shows it:

```kumiki fragment
type Todo = {text: Text}
slot todos : Map(Text, Todo) = {"a": {text: "milk"}}

tile Todos = column(for k in todos.keys input(bind=todos[k].text) {key: k})
```

A row can also show its value with `value=`, carry its key in its props, and leave the write to a reducer on the row's event, which writes the list at that key:

```kumiki fragment
type Todo = {text: Text}
slot todos : Map(Text, Todo) = {"a": {text: "milk"}}

tile TodoText in=Text = input(value=todos[$1].text) {todoId: $1}
tile Todos = column(for k in todos.keys TodoText(k) {key: k})

reducer editTodo
    on=ui.input(TodoText)
    do= todos[$el.todoId].text := $event.value
```

### 5.1.1 Elements That Support `bind`

| Element | Acceptable types |
|---|---|
| `input` | `Text` (`type=text/email/password/url/search/tel`, or any other field whose value is the text typed: `number/date/datetime-local/time/month/week/color`), `Int`/`Float` (`type=number`), `Time` (`type=date/datetime-local`) |
| `textarea` | `Text` |
| `editable` | `Text` (the field's text, with a `"\n"` for each line break) |
| `select` | Any (a type the `value` of each of `options` is assignable to) |
| `slider` | `Int` / `Float` (an `Int` with a whole `min` and `step`) |
| `check` / `switch` | `Bool` |
| `radio` | One of a union type |

A bind outside this table is an error: [E0226](./errors.md#e0226-input-bind-type) on an `input`, a `textarea`, an `editable` and a `slider`, and on the others as the paragraphs below say. No other builtin takes a `bind=`, and a call to a tile the program defines does not pass one on to the control it renders: either is [E0243](./errors.md#e0243-bind-on-no-control). A control wrapped in a tile binds in that tile's body, through the tile's input where the tile is used for several places: `tile TitleField in=Text = input(bind=notes[$1].title)`.

An `input` bound to an `Int`, `Float` or `Time` reads its text the way `Int.parse` / `Float.parse` / `Time.parse` do ([Standard Library §2.4.3](./stdlib.md#_2-4-3-type-conversion)) and writes the value it reads. The type is the bound position's base: the slot's type followed through a record field, an index into a `List` or a `Map`, or an `Option`'s or a `Result`'s payload with `.get`, and unaliased, so `type Qty = Int where positive` and a `nominal Int` read as an `Int`. A program's own union that reads as an `Option` or a `Result` ([Standard Library §2.2.3's dispatch rule](./stdlib.md#_2-2-3-list-t)) is followed through `.get` as that type, so with `type Pick = Some(Int) | None`, `bind=pick.get` reads its text as an `Int`. The reading is `T.parse`'s exactly — `".5"`, which a number field can hold, is no `Float`, and `"1e3"` is a `Float` and no `Int`. Text that spells no value of the base (`""`, or `"1.5"` for an `Int`) is refused as a refinement violation is ([§5.1.2](#_5-1-2-handling-of-refinement)): the slot keeps the last value it accepted, the field keeps what was typed, and `error(field=…)` names the reading it failed ([§5.7.2](#_5-7-2-standard-messages)). A `Time` is shown to a `type="date"` field as `yyyy-MM-dd`, and to a `type="datetime-local"` one as `yyyy-MM-ddTHH:mm`, on the local clock `Time.parse` reads a zone-less string on, so what the field shows reads back as the same day, or the same minute. A `Text` is written as typed, so it goes with any field whose value is the text typed; an `Int`, `Float` or `Time` goes only with the field kinds in the table, whose text it round-trips through. Any other pairing — a `Time` in a `type="time"` field, an `Int` in a text field, a `Bool`, or an `Option` bound whole rather than through `.get` — is reported by `kumiki check` ([E0226](./errors.md#e0226-input-bind-type)). (`type="datetime"` is obsolete in HTML and renders as a text field.)

`check` / `switch` show the bound `Bool` and write the box's new state back when it is ticked; `radio(group=…, bind=b, value=V)` is selected exactly when `b == V` and writes `V` when it is chosen. All three go through the same write-back as `input` — the refinement refusal of [§5.1.2](#_5-1-2-handling-of-refinement) included — and it runs before the control's own `onClick` / `onChange`, so a handler reads the slot already written: moving `check(value=b, onClick=toggle)` to `check(bind=b, onClick=toggle)` inverts `b` twice, and the `onClick` has to go. With a `bind=`, the argument that decides the selection of an unbound control — `value=` on `check` / `switch`, `selected=` on `radio` — is not read ([W0216](./errors.md#w0216-selection-beside-bind-warning)); a radio's own `value=` is still what it writes. A `bind` of another type on `check` / `switch`, or a radio `value` that is not a value of the bound type, is reported by `kumiki check` ([E0201](./errors.md#e0201-type-mismatch), or [E0216](./errors.md#e0216-unknown-variant) for a variant of another union), and so is a bound radio with no `value=` to write ([E0225](./errors.md#e0225-radio-bind-without-value)).

A `select` shows the option whose `value` equals the bound value and writes the `value` of the option chosen, unchanged, so each option's `value` has to be a value the bound position takes, as the right-hand side of an assignment to it has to be: `select(bind=n, options=[{label: "One", value: "1"}])` on `slot n : Int` would put the text `"1"` in the slot. `kumiki check` reports it ([E0201](./errors.md#e0201-type-mismatch), or [E0216](./errors.md#e0216-unknown-variant) for a variant of another union written in a literal option), at the `value` of an option written as a literal, and at the option or the list where it is any other expression. An `Int` value goes into a `Float`.

### 5.1.2 Handling of refinement

For `slot draft : Text where len-lt(280)`, when the input exceeds 280 characters the value is **refused**: the slot keeps the last value it accepted. There is one mode, and it is deliberately quiet — a half-typed value is expected, not a defect, so nothing is reported. A refinement violation on the **assignment** path (`draft := …` inside a reducer) is the opposite case — it discards the whole reducer batch and is reported, see [batching](./runtime.md#a-batch-commits-all-or-nothing).

The slot's declared default is not refused, whatever its type says ([Runtime §10.3.3](./runtime.md#a-write-may-put-the-default-back)): emptying a field whose slot starts out as `""` puts `""` back, and `error(field=…)` shows the message a pristine field has.

The control keeps what was typed, so the field and the slot disagree until the field is edited to a value the slot accepts. `error(field=draft)` speaks for **what the field shows** ([§5.7.1](#_5-7-1-refinement-violation-of-an-individual-field)): while the field shows a value the refinement refused, the message is that value's. A reducer that gives the field's place a value of its own moves the field with it, and the message then follows the slot again, whether or not that is the value the slot held already: `draft := {name: "", email: ""}` empties a field that shows `foo` over an empty `draft.email`. One that only carries over what the slot holds there, as `draft := draft.copy(name = …)` does for `draft.email`, and as `title := title.trim` does, leaves the field alone unless the slot's value there changes. The same holds for text a bound `Int`, `Float` or `Time` cannot read at all ([§5.1.1](#_5-1-1-elements-that-support-bind)), on a slot with a refinement or without one: its message is the reading's, and comes before any refinement's. So the field shows a value the slot does not hold only together with the message saying why. Two refinements of that rule: the field in question is the one in the same view — with one app mounted into several hosts ([runtime.md §10.9](./runtime.md#_10-9-runtime-api-for-embedding)), each view's `error(field=…)` speaks for its own view's field, which in every other view still shows the slot's value; and during an IME composition the message is settled once, when the composition ends, not re-derived for every intermediate value the composition passes through.

```kumiki snippet
input(bind=draft)
error(field=draft)
```

A `strict` prop, which an earlier revision of this section specified as a second mode (take the refused value and turn a form-level `valid` flag false), is [E0219](./errors.md#e0219-bind-strict-prop). Nothing ever read that flag, and a slot that holds a value its own type refuses, other than the default it starts out with, is what every other path to it is built to prevent.

---

## 5.2 Form Elements

When you want to commit-submit multiple inputs together, create a **tile that wraps the form**:

```kumiki fragment
slot loginEmail    : Text                = ""
slot loginPassword : Text     volatile   = ""
slot loginError    : Option(HttpError)   = None
slot loginPending  : Bool                = false

tile LoginForm
    = form(
        column(
          label(text="Email") {for: "loginEmail"},
          input(bind=loginEmail, type="email", id="loginEmail", required=true),
          label(text="Password") {for: "loginPw"},
          input(bind=loginPassword, type="password", id="loginPw", required=true,
                auto-complete="current-password"),
          when(loginError.is-some,
            text(loginError.get.message) {color: "danger"}),
          button(text="Log in", type="submit", loading=loginPending) {bg: "primary"}
        ) {gap: "sm"}
      )

reducer doLogin
    on=ui.submit(LoginForm)
    do= loginError := None
        loginPending := true
        emit login({email: loginEmail, password: loginPassword})

effect login    cap=http.post
                in={email: Text, password: Text}
                out=Result(SessionId, HttpError)
                policy=latest
                map-request={url: "/api/auth/login", body: Json($1), decode: Decoder.Json(SessionId)}
```

### 5.2.1 form props

| prop | Type | Meaning |
|---|---|---|
| `auto-complete` | `Text` | Browser autocomplete: `on` / `off` |
| `novalidate` | `Bool` | Suppress HTML5 standard validation |

Without `novalidate=true` the browser validates first: a control that fails `required`, or the check its `type` brings (`type="email"`, `type="number"`, …), stops the submit with the browser's own message, and the form's reducer does not run. With it, the submit reaches the app. The form's own judgement of the slots bound inside it ([5.2.2](#_5-2-2-submit-behavior)) is made either way.

Do not write `onSubmit` on the form itself. For the submit handler, write `ui.submit(WrapperTile)` in the reducer's `on=`, using **the name of the tile that wraps the form**.

### 5.2.2 Submit Behavior

- If every slot a control inside the form binds passes validation, the `ui.submit(WrapperTile)` reducer is called
- If even one fails, it is not called (individual error displays do appear)
- What is judged is what each control **shows** — the judgement `error(field=…)` makes ([§5.1.2](#_5-1-2-handling-of-refinement)), in its order: text an `Int` / `Float` / `Time` field shows that reads as no value of that type at all; else a value the refinement refused that a control inside the form still shows; else the slot's own value. So a pristine field whose declared default fails its refinement holds the form back ([§5.6](#_5-6-validation-strategy)) — with or without an `error(field=…)` tile to say why, so a form holding such a field should carry one — and so does a field showing a refused edit or unreadable text: the reducer would otherwise read the slot's last accepted value, which is not what the field shows
- Only slots bound inside the form count, and only the form's own controls speak for them. A slot the form's controls do not bind is not asked about, and a refused value shown by a control **outside** the form does not hold it back: the form's own control shows the slot's value, which is what the reducer reads. `error(field=…)` speaks for the whole view being rendered, so an `error` tile inside the form can show a message for that outside edit while the form submits
- Fires by clicking `button(type="submit")`, or by pressing the Enter key in an `input`
- A click reducer on that button — `ui.click` on it, one lifted onto it from a tile that wraps it, or an `onClick=` argument — is independent of the submit: clicking the button runs the click reducer **and** submits the form. Nothing a click reducer is bound to cancels the click, so `type` is the one thing here a click reducer can't replace: a click reducer never keeps a button inside a form from submitting it, and `type="button"` does. (A `disabled` or `loading` button does not submit either: it is disabled, so it is never activated.)
- `type` is one of `submit` / `button` / `reset`, written through to the DOM verbatim, and is only meaningful inside a form. A button that does **not** write one keeps the HTML default, which is `submit` — so a button inside a form that is not meant to submit it must say `type="button"`. A literal outside the three is [E0201](./errors.md#e0201-type-mismatch): an invalid `type` attribute resolves to `submit`, so the typo submits
- A `type="reset"` button with a click reducer runs the reducer **and** resets the form, which puts the fields' DOM values back to their defaults but leaves the `bind`ed slots as they were — nothing listens for `reset`. To clear a form, write the slots in a reducer on a `type="button"` button, or in the one the submit runs ([§5.2.3](#_5-2-3-clearing-a-form-and-adding-an-empty-row))

### 5.2.3 Clearing a Form, and Adding an Empty Row {#_5-2-3-clearing-a-form-and-adding-an-empty-row}

A field starts out empty, and the rules on its type may refuse an empty value. The slot's declared default is not held to them, and a write may put it back ([Runtime §10.3.3](./runtime.md#a-write-may-put-the-default-back)), so the reducer that uses what was typed also clears the form:

```kumiki fragment
type Member = {name: Text where nonempty, email: Text where email}

slot members : List(Member) = []
slot draft   : Member       = {name: "", email: ""}

reducer add on=ui.submit(MemberForm)
    do= members := members.push(draft)
        draft   := {name: "", email: ""}

tile MemberForm = form(column(
    input(bind=draft.name,  id="name"),  error(field=draft.name),
    input(bind=draft.email, id="email"), error(field=draft.email),
    button(text="Add", type="submit")))
```

Each field is judged on its own, so a reducer may fill in one (`draft.name := profile.name`) while the others are still empty.

**An empty row.** `members` takes no `{name: "", email: ""}`: its default holds no row, so nothing says that one may be empty, and code that reads a `Member` from it may rely on its rules. Keep the row being written in a slot of its own, as `draft` above, and add it once it is submitted. Where rows are edited in place and one may stay unfinished, that is another type: declare the rows without the rules (`type MemberRow = {name: Text, email: Text}`) and make `Member`s of them where they are used. A literal that a row's rules refuse is [E0247](./errors.md#e0247-refused-literal).

Working example: [49-add-and-clear-a-form](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/49-add-and-clear-a-form.kumiki).

---

## 5.3 Common props for Input Elements

| prop | Type | Meaning |
|---|---|---|
| `bind` | slot, or a path into one ([§5.1](#_5-1-two-way-binding-of-individual-inputs)) | Two-way binding |
| `value` | expr | One-way value (instead of `bind`; updated in a reducer, [§5.3.4](#_5-3-4-one-way-value)) |
| `onChange` | reducer name | Reducer called when the value changes |
| `onInput` | reducer name | Called on the input event (more frequent than onChange) |
| `placeholder` | `Text` | Placeholder (`input` / `textarea` / `select`) |
| `disabled` | `Bool` | Disable |
| `readonly` | `Bool` | Read-only. A `button` and a `select` have no such state ([W0222](./errors.md#w0222-unread-prop-warning)), and a browser ignores it on a `check`, `radio`, `switch` and `slider` |
| `required` | `Bool` | Required ([§5.3.2](#_5-3-2-required)) |
| `auto-focus` | `Bool` | Focus when the control appears ([§5.3.3](#_5-3-3-auto-focus)) |
| `auto-complete` | `Text` | `email` / `current-password` / `new-password` / `off`, etc. (every control but `button` and `editable`) |
| `id` | `Text` | HTML id (referenced by a label's `for`) |

### 5.3.1 By input type

```kumiki snippet
input(bind=email, type="email", auto-complete="email")
input(bind=password, type="password", auto-complete="current-password")
input(bind=age, type="number", min=0, max=120)
input(bind=birthday, type="date", min="1900-01-01")
input(bind=search, type="search")
input(bind=phone, type="tel", pattern="[0-9\\-]+")
```

`min`, `max`, `step` and `pattern` are HTML's attributes of the same names. The browser compares `min`, `max` and `step` with the value of a `number`, `range`, `date`, `time` or `datetime-local` field, and `pattern` with the text of a `text`, `search`, `url`, `tel`, `email` or `password` one. Among the controls, only `input` has them. (A `slider`'s `min`, `max` and `step` lay out its track, and are numbers.)

- Each is written as its value's `show`, so `min=0` and `min="0"` are the same limit. An empty text is no limit.
- A `Time` in `min` or `max` is written as the field's own text is: `yyyy-MM-dd` for `type="date"` and `yyyy-MM-ddTHH:mm` for `type="datetime-local"`. No other field compares one, so a `Time` limit on it is [E0201](./errors.md#e0201-type-mismatch).
- HTML counts a field's steps from its `min`, each of 1 unless `step` says otherwise, and refuses a value between two of them: `min=0.5` alone allows 0.5, 1.5, 2.5 and so on. A field bound to a `Float` with no `step` is therefore written with `step="any"`, which allows every number.
- The browser reads `pattern` as a regular expression in its strictest mode (the `v` flag) and ignores one it cannot read, so a `-` that stands for itself in a character class is escaped, as above.

They are the browser's validation, made as the form is submitted ([§5.2.1](#_5-2-1-form-props)). A value past a limit still reaches the slot as it is typed; a rule the slot itself has to hold is a refinement ([§5.1.2](#_5-1-2-handling-of-refinement)).

### 5.3.2 `required`

A form with no `novalidate=true` does not submit while a `required` control in it is empty ([§5.2.1](#_5-2-1-form-props)). What counts as empty is HTML's rule for the element:

| Control | Empty while |
|---|---|
| `input`, `textarea` | it holds no text, or no file for `type="file"` |
| `check`, `switch` | it is off |
| `radio` | no radio of its `group` is chosen; one `required` radio is enough for the group, and one in no group is never asked about ([W0226](./errors.md#w0226-required-radio-without-group-warning)) |
| `select` | it shows its `placeholder`, which it does whenever no option has its value |

A `select` written without a `placeholder` always shows one of its options, so it is never empty. The other controls have no empty state for the browser to find: `slider` always has a number, and HTML validates neither a `button` nor an `editable`. A `required` written on one of those is reported as a prop nothing reads ([W0222](./errors.md#w0222-unread-prop-warning)).

Working example: [51-required-controls](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/51-required-controls.kumiki).

### 5.3.3 `auto-focus`

A control with `auto-focus=true` takes the focus when it appears:

- when the app mounts it, on the first render, when the route's path changes, or as a `when`, an `if` or a `match` comes to show it;
- when the `modal`, `drawer` or `popover` it is in opens, each time;
- when its `auto-focus` turns `true`, or the `hidden` of a tile it is in turns `false`;
- when it takes the place of a control with another `id`, or bound to another slot, as the field of a wizard's next step does.

It takes the focus once each time. A render that updates the control, or that makes it anew where it stood because something beside it came or went, leaves the focus where the user has put it, and so does a change of theme, or a window made wider than a breakpoint at which the control is `hidden`.

Of several that appear together, the first in the document that can take the focus has it: one that is disabled, or inside a closed overlay, is passed over. A control that a `tile.mount` reducer brings on screen, such as one in a `modal` it opens, comes before those of the render the tile mounted in. When the app is mounted in several places, the controls in the one that has the focus come first.

The focus moves once the reducer that brought the control on screen has ended, with everything it ran, and it is a focus like any other: `ui.focus` on the control runs its reducer, and that is an episode of its own.

A served page ([Runtime §10.6.1](./runtime.md#_10-6-1-ssr)) does not carry `auto-focus`. The control is focused as the client mounts, unless something on the page already has the focus, such as a field the user has started to fill in.

---

### 5.3.4 One-way `value`

A control given its value with `value=` rather than `bind=` shows that value and writes nothing. What the user does to it goes to the reducer on its event, and the reducer decides what becomes of it:

```kumiki fragment
tile Topping in=Text = check(value=toppings.has($1), label=$1) {name: $1}

reducer pick on=ui.change(Topping)
    do= if toppings.has($el.name) || toppings.size < 2
          then toppings := toppings.toggle($el.name)
```

Once the event has been handled, the control shows the value its tile was last rendered with. A third topping ticked above is refused, so its box is empty again. The same holds when no reducer wrote anything, when one wrote another value than the one chosen, and when no reducer listens at all. The `selected` of a `radio` and the `text` of an `editable` are one-way values too, and refusing the choice of a `radio` chooses the one of its `group` that was chosen before.

When that is depends on the control:

| Control | Shows its value again |
|---|---|
| `check`, `switch`, `radio`, `select` | after each change |
| `slider` | after each change, and once it is let go while it is being dragged |
| `input`, `textarea`, `editable` with a `ui.input` reducer (or an `onInput`) | after each input, or once an input method has composed the word |
| `input`, `textarea`, `editable` without one | when the user leaves the field, after its `ui.change` reducer |

A field keeps what is typed until the user leaves it when nothing listens for each input, so a reducer on `ui.change` receives the whole text. A render that gives the field another `placeholder`, but no other value, leaves the text there too. Text put back leaves the caret, and what is selected, between the characters it was between. A number is left as it is written while it reads as the value, as `1.0` does on the way to `1.05`, and so is a number, date or time the user is part of the way through typing, or has emptied to type another, until they leave the field.

A control given neither a `bind` nor a value holds what the user gives it, and the program does not change it: a render that gives its tile another `placeholder` leaves the text there. A `select` whose chosen option is no longer among its `options` shows its `placeholder`, or its first option without one. A bound control that shows a value its slot refused keeps it, with the message of the refinement ([§5.1.2](#_5-1-2-handling-of-refinement)).

Working example: [one-way-value-follows-the-slot](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/one-way-value-follows-the-slot.kumiki).

## 5.4 Delivering Individual Input Events to a reducer

When `bind` is not enough (e.g., you want to run custom processing on every input), wrap that input in a **dedicated small tile** and receive `ui.input` / `ui.change`:

```kumiki fragment
slot query : Text       = ""
slot hits  : List(Text) = []

effect search cap=http.get
              in=Text
              out=Result(List(Text), HttpError)
              policy=debounce(200ms)
              map-request={url: "/api/search", query: {"q": $1}, decode: Decoder.Json(List(Text))}

tile SearchInput = input(bind=query, type="search", aria-label="Search")

reducer searchTyped on=ui.input(SearchInput)  do= emit search(query)
reducer found       on=search.ok($hits, $sent) do= if $sent == query then hits := $hits
```

`query` holds the new text by the time the reducer runs: a `bind` writes ahead of the event it came with.

`debounce` holds a request back while the typing goes on, and does not stop one already sent. The answers may arrive in another order than the requests went, so `found` keeps only the one for the text the field still holds.

A value that other slots determine needs no event. Work it out where it is used: a slot that a reducer writes on the input of one field is out of date once the other field changes ([§5.6.1](#_5-6-1-cross-form-example)).

`ui.input(TileName)` receives events from the **root element** rendered by the TileName tile. For a composite tile, to target something other than the root element, split it into finer tiles.

---

## 5.5 select / radio

### 5.5.1 select

```kumiki fragment
type Filter = All | Active | Done
slot filter : Filter = All

tile FilterSelect = select(
                      bind=filter,
                      options=[
                        {label: "All",    value: All},
                        {label: "Active", value: Active},
                        {label: "Done",   value: Done}
                      ],
                      placeholder="Filter")
```

#### Three value/state Binding Forms

| Form | Example | Purpose |
|---|---|---|
| `bind=<slot>` | `bind=filter` | Directly tied to a single slot. Updates the slot automatically on change |
| `bind=<path>` | `bind=draft.priority`, `bind=issues[id].status` | Bind to a path into a slot: a field, `.get` or an index. Immutable update via `_setPath` |
| `value=<expr>` | `value=issues[id].status` | **One-way**: shows the value and writes nothing ([§5.3.4](#_5-3-4-one-way-value)). Handle change yourself in a `ui.change(SelectTile)` reducer |

In the `value=` form, on a change event the reducer subscribing to `ui.change(<SelectTile>)` is called, and you can receive the selected variant value via `$event.value`:

```kumiki fragment
tile StatusSelect = select(value=issues[iid].status,
                           options=statusOptions(),
                           placeholder="Status")

reducer updateStatus
    on=ui.change(StatusSelect)
    do= match routeIssueId(route) with
          | Some(iid) -> { issues[iid].status := $event.value;
                           issues[iid].updatedAt := now }
          | None      -> ()
```

#### Change Detection for `input` / `textarea`

In addition to updating a slot via `bind=`, input/textarea can also fire via the `ui.change(InputTile)` / `ui.input(InputTile)` reducers. `$event.value` holds the current text.

### 5.5.2 radio

radio has a `group` prop for grouping. It is the HTML `name` attribute of the radio's `<input>`, so the radios that share a `group` are one set, of which at most one is checked at a time:

```kumiki fragment
tile FilterRadioAll    = radio(group="filter", value=All,    selected=(filter == All))    {label: "All"}
tile FilterRadioActive = radio(group="filter", value=Active, selected=(filter == Active)) {label: "Active"}
tile FilterRadioDone   = radio(group="filter", value=Done,   selected=(filter == Done))   {label: "Done"}

tile FilterRadioGroup = column(FilterRadioAll, FilterRadioActive, FilterRadioDone)

reducer setFilterAll    on=ui.change(FilterRadioAll)    do= filter := All
reducer setFilterActive on=ui.change(FilterRadioActive) do= filter := Active
reducer setFilterDone   on=ui.change(FilterRadioDone)   do= filter := Done
```

Alternatively, if you receive a union type directly via `bind`, a single reducer is unnecessary:

```kumiki fragment
tile FilterRadioGroup = column(
                          radio(group="filter", bind=filter, value=All)    {label: "All"},
                          radio(group="filter", bind=filter, value=Active) {label: "Active"},
                          radio(group="filter", bind=filter, value=Done)   {label: "Done"})
```

This is the recommended approach.

A radio written with `name` instead of `group`, as an argument or in its props block, is grouped by it the same way. With both, `group` is the one read, and `kumiki check` warns about the `name` ([W0217](./errors.md#w0217-name-beside-group-warning)).

---

## 5.6 Validation Strategy

Kumiki validation has **three layers**:

| Layer | Responsible for | Example |
|---|---|---|
| Type | Compiler | You cannot put a string into `slot age : Int` |
| refinement | Runtime | `age : Int where between(0, 120)` |
| Cross-form | reducer / fn | "password and password-confirm match" |

The refinement layer covers **every** predicate [§1.3.3](./language.md#_1-3-3-registered-refinement-predicates) registers, including the ones the standard library's domain types are declared with — `Email`, `Url`, `Uuid` and `HttpStatus` are refined nominals ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)), so a slot declared with one is checked exactly as a slot written `Text where email` is. A predicate the toolchain cannot lower to a check is a build error ([E0803](./errors.md#e0803-unimplemented-refinement)), never a check that passes.

The two write paths differ in how loud they are, and a `bind` is further judged only at the path it writes (below). An assignment is judged on the whole value, even one that writes a single field (`signup.name := …`):

- **Assignment** (`age := …` in a reducer) discards the whole batch and reports it — no slot written, no effect emitted ([Runtime §10.3.3](./runtime.md#_10-3-3-batching)).
- **`bind`** refuses the value for that field alone and reports nothing, because a half-typed value is expected rather than a defect. The field keeps showing it, and `error(field=…)` renders its message ([§5.1.2](#_5-1-2-handling-of-refinement)).

Neither gates the **declared default**: `slot email : Email = ""` starts out holding a value its own refinement rejects, which is what puts a message on a pristine form ([§5.7.1](#_5-7-1-refinement-violation-of-an-individual-field)), and both can put it back ([§5.2.3](#_5-2-3-clearing-a-form-and-adding-an-empty-row)).

A `bind` into part of a slot — `input(bind=form.age)`, `input(bind=draft.nick.get)` — is judged **at the path it writes**: the predicates along that path, on the slot's own type included, and every one below where it ends. A predicate on a sibling is not on that path, so a sibling that fails does not refuse the write. That is what lets a record whose default fails several fields be filled in any order. The field that shows a refused value is laid over the slot as it is now when `error(field=…)` judges it, so a sibling written afterwards does not bring back a message that field no longer deserves. A control bound to the whole slot shows the value the fields bound into it sit in, so when both show refused values the slot's is laid first and the fields' over it.

### 5.6.1 Cross-Form Example

```kumiki fragment
slot pw  : Text volatile = ""
slot pw2 : Text volatile = ""

fn matching(first: Text, second: Text) -> Bool = first == second

effect signUp cap=http.post
              in={password: Text}
              out=Result(Unit, HttpError)
              map-request={url: "/api/sign-up", body: Json($1), decode: Decoder.None}

reducer doSignup
    on=ui.submit(SignupForm)
    do= if matching(pw, pw2) then emit signUp({password: pw})

tile SignupForm = form(
    column(
        input(bind=pw, type="password", required=true)
          {id: "pw", aria-label: "Password", auto-complete: "new-password"},
        input(bind=pw2, type="password", required=true)
          {id: "pw2", aria-label: "Password again", auto-complete: "new-password"},
        when(pw2 != "" && not matching(pw, pw2),
          text("Passwords don't match") {color: "danger"}),
        button(text="Sign up", type="submit", disabled=not matching(pw, pw2)) {id: "send"}
    ) {gap: "sm"}
)
```

- The mismatch is worked out from both slots wherever it is needed, so an edit to either field moves the message and the button. A slot written on the `ui.input` of the second field would not notice the first one changing later.
- The submit asks again. The disabled button is for the visitor to see, and not every submit of a form goes through it.

Working example: [50-password-confirmation](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/50-password-confirmation.kumiki).

---

## 5.7 Error Display

### 5.7.1 refinement Violation of an Individual Field

Display via the `error` element:

```kumiki snippet
input(bind=email, type="email")
error(field=email)
```

`error(field=...)` is a built-in tile that renders the target field's current validation error: it reads the predicate off the slot and renders the message for it whenever the value the field **shows** fails, and nothing otherwise. That is the slot's current value, except while a bound control shows a value the refinement refused ([§5.1.2](#_5-1-2-handling-of-refinement)), which is judged instead. A slot whose type carries no refinement therefore has no message for any value — which is a statement about the slot, not about the value in it. What it can still show is the one message that is not about a value: while a bound `input` shows text that does not read as the slot's `Int`, `Float` or `Time` at all ([§5.1.1](#_5-1-1-elements-that-support-bind)), the message is that reading's (`int` / `float` / `time` below), on any slot and before any refinement — `"1.5"` into an `Int where between(0, 120)` is not a whole number, not a number out of range.

A type carrying several predicates ([§1.3.1](./language.md#_1-3-1-syntax)) renders the message of the **first one the current value fails**, in the order §1.3.1 gives them. On `slot draft : Text where nonempty where len-lt(7) = ""` a pristine field reads "Required", not a bound the empty value is well inside.

`field=` names a slot, or a **path** into one: the slot's name followed by steps, each a record field (`form.email`), `.get` into an `Option`'s or a `Result`'s payload (`draft.get.title`), or an index into a `List` (`rows[0]`, `rows[i]`) or a `Map` (`book["b"]`, `book[k]`). A program's own union that reads as an `Option` or a `Result` ([Standard Library §2.2.3's dispatch rule](./stdlib.md#_2-2-3-list-t)) is stepped through with `.get` as that type: with `type Seats = Some(Int) | None`, `error(field=seats.get)` names the `Some`'s payload.

```kumiki snippet
input(bind=form.email, type="email")
error(field=form.email)
input(bind=form.age, type="number")
error(field=form.age)
```

With a path, the tile renders only a failure at or below it. The slot is judged at the path the way a `bind` to that path is ([§5.6](#_5-6-validation-strategy)) — the predicates along it and every one below where it ends — so a sibling's failure is not the tile's. On a record whose `email` and `age` both fail, `error(field=form.email)` renders the email's message and `error(field=form.age)` the age's, wherever each field sits in the record. Text a bound `input` cannot read is a failure at the path the input binds: `"1.5"` in the age field is "Must be a whole number" under `error(field=form.age)`, and is not the message under `error(field=form.email)`. A bare slot keeps the whole of it: `error(field=form)` renders the first failure anywhere in `form`. A path that reaches no value — `.get` on a `None` or an `Err`, an index past the end of the `List`, a key the `Map` lacks — has nothing there to fail, and renders nothing.

An index's key is any expression of the index's type — an `Int` for a `List`, the key type for a `Map` — read again on every render, as it is in `bind=rows[i].title` ([§5.1](#_5-1-two-way-binding-of-individual-inputs)). When the slot `i` changes, `error(field=rows[i].email)` renders the failure of the element `i` then names, and inside a `for` over a `Map`'s keys, `error(field=book[k].email)` puts each entry's message beside it. A key that names no element renders nothing, as a literal one does. The key is a read like any other: if reading it panics — `rows[sel.get].email` with `sel` holding `None`, `rows[order[i]].email` with `order` empty — the render panics, as it does for `bind=`. Only a path that reaches no value renders nothing.

The path is checked against the slot's type: a field the record lacks, by a field step or a `Text` literal key, or a field step into a union or a `Tuple`, is [E0108](./errors.md#e0108-undef-member), a `List` index that is no `Int`, or a `Map` key of another type, is [E0201](./errors.md#e0201-type-mismatch), an index into a `Set` is [E0232](./errors.md#e0232-index-into-set), and an index into a scalar, an `Option`, a `Result`, a `Tuple` or a union, or into a record by a key that is no `Text`, is [E0238](./errors.md#e0238-unindexable-read). Anything else names no place in a slot, so there is no failure the tile could render, and is [E0230](./errors.md#e0230-error-field-not-path): a literal (`field="email"`), a local name such as a `for` variable or a tile's `$1`, the `route` slot, a member that derives a value (`.length`), or a member step into a union other than `.get` on one read as an `Option` or a `Result`, a call, any other expression, or an index into a record whose key names one of its fields or is a computed `Text`. So is an `error()` with no `field=`. A `field` written in the `{…}` block is the same prop, read and judged as `field=` is, except in a tile-test's `expect`, whose block is not compared: a `field` there is not read, and is E0230.

### 5.7.2 Standard Messages

| Predicate | Default |
|---|---|
| `email` | "Invalid email format" |
| `url` | "Invalid URL" |
| `uuid` | "Invalid identifier" |
| `nonempty` | "Required" |
| `len-eq(N)` | "Must be exactly N characters" |
| `len-lt(N)` / `len-gt(N)` | "Must be less than / more than N characters" |
| `between(A, B)` | "Must be between A and B" |
| `positive` / `negative` | "Must be positive" / "Must be negative" |
| `regex(P)` | "Does not match pattern" |
| `one-of(...)` | "Must be one of: ..." |
| `int` (text that is no `Int`, [§5.1.1](#_5-1-1-elements-that-support-bind)) | "Must be a whole number" |
| `float` (text that is no `Float`) | "Must be a number" |
| `time` (text that is no `Time`) | "Must be a date" |

Override custom messages via `theme.errors`, keyed by the table's first column — `int` / `float` / `time` included:

```kumiki snippet
theme MyTheme = {
    ...,
    errors: {
        email: "Please enter a valid email address",
        nonempty: "This field is required"
    }
}
```

---

## 5.8 UI During Submission

```kumiki fragment
slot loginPending : Bool = false

reducer doLogin
    on=ui.submit(LoginForm)
    do= loginPending := true
        emit login({email: loginEmail, password: loginPassword})

reducer loginOk
    on=login.ok($s, _)
    do= loginPending := false
        session := Some($s)
        emit navigate({path: "/app", params: {}, query: {}})

reducer loginErr
    on=login.err($e, _)
    do= loginPending := false
        loginError := Some($e)
```

`button.loading` automatically shows a spinner and disables the button.

---

## 5.9 Multi-step Forms

```kumiki fragment
type Step = Account | Profile | Confirm

slot step : Step = Account
slot acct : {email: Text, pw: Text}     = {email: "", pw: ""}
slot prof : {name: Text, bio: Text}     = {name: "", bio: ""}

fn nextStep(s: Step) -> Step = match s with | Account -> Profile | Profile -> Confirm | Confirm -> Confirm
fn prevStep(s: Step) -> Step = match s with | Profile -> Account | Confirm -> Profile | Account -> Account

tile NextBtn = button(text="Next") {bg: "primary"}
tile PrevBtn = button(text="Back") {variant: "ghost"}

reducer next on=ui.click(NextBtn) do= step := nextStep(step)
reducer prev on=ui.click(PrevBtn) do= step := prevStep(step)

tile Wizard = column(
                ProgressIndicator(step),
                match step with
                  | Account -> AcctStep
                  | Profile -> ProfStep
                  | Confirm -> ConfirmStep,
                row(PrevBtn, NextBtn) {gap: "sm"})
```

Splitting each step into an independent tile makes it easier for the AI to track as well.

---

## 5.10 File Upload

```kumiki fragment
slot avatar : Option(File) = None

tile AvatarPicker = input(type="file", accept="image/*")

reducer pickFile
    on=ui.change(AvatarPicker)
    do= avatar := $event.files.head

tile UploadBtn = button(text="Upload")

reducer upload
    on=ui.click(UploadBtn)
    do= match avatar with
            | Some(f) -> emit uploadFile({file: f})
            | None    -> ()

tile AvatarUpload = column(
                      AvatarPicker,
                      when(avatar.is-some,
                        image(src=file-url(avatar.get)) {w: 100, h: 100, aspect: "1/1"}),
                      UploadBtn)

effect uploadFile  cap=http.post
                   in={file: File}
                   out=Result({url: Url}, HttpError)
                   policy=latest
                   map-request={url: "/api/upload", body: Multipart({file: FileV($1.file)}), decode: Decoder.Json({url: Url})}
```

`file-url(file)` is a built-in equivalent to `URL.createObjectURL` (with automatic release). It takes a `File` and answers a `Text`; anything else is [E0201](./errors.md#e0201-type-mismatch) at the argument. The slot that `$event.files.head` is stored in is an `Option(File)`, which is not a `File`: take the file out with `.get` where the slot is known to hold one, as above, or with a `match`. A URL already held in a `Text` goes to `image(src=…)` as it is.

`accept` and `multiple` are only valid when `type="file"`. Used on any other `type` — or with `type` omitted (which defaults to `"text"`) — the typecheck rejects them with [E0206](./errors.md#e0206-file-only-prop).

---

## 5.11 Design Decision Record

| Decision | Rationale |
|---|---|
| Tie slots directly via `bind` | Eliminates the dual controlled/uncontrolled model |
| Event selectors are tile names only | Removes dependence on CSS knowledge; consistent with Kumiki's layer separation |
| Bind the form's submit handler to the wrapper tile, not the form itself | "Which reducer receives it" is visible in one place in the tile tree |
| Type-level validation via refinement | "If the type passes, the value is valid" |
| Centralize error messages in the theme | i18n and consistency |
| Express multi-step via slots | Avoids adding a dedicated wizard DSL |
| Files are a `File` type rather than `Bytes` | Structures size, MIME, and name |
| `radio`'s `group` prop | Wraps the HTML name attribute, kept self-contained within Kumiki |

---

## 5.12 Next

- HTTP details → [HTTP / Storage](./http.md)
- Lifecycle → [Lifecycle](./lifecycle.md)
