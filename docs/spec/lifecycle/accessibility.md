# 7.3 Accessibility {#accessibility}

This section defines the rules a program keeps for users of screen readers and keyboards, and what the runtime does by itself.

## 7.3.1 Rules for Names {#rules}

`kumiki check --strict-a11y` checks these rules and reports an error where one is broken. Without the option they are not checked.

| What | Rule | Code |
|---|---|---|
| `button` | Give it a text or an `aria-label` | [E0701](../errors/tiles.md#e0701) |
| `image` | Give it an `alt`. For a decoration, `alt=""` | [E0702](../errors/tiles.md#e0702) |
| `link` | Give it a text or an `aria-label` | [E0703](../errors/tiles.md#e0703) |
| `label` | In `for`, write an `id` that exists in a `tile` | [E0705](../errors/tiles.md#e0705) |
| [input elements](../forms/controls.md#label) | Name them with a `label` or an `aria-label` | [E0706](../errors/tiles.md#e0706) |

```kumiki fragment
slot email : Text = ""

tile CloseBtn = button(text="×") {aria-label: "Close"}
tile Contact  = column(
    label(text="Email", for="email"),
    input(bind=email, type="email") {id: "email"},
    image(src="/line.png", alt=""),
    CloseBtn)
```

## 7.3.2 Done for You {#automatic}

| What | Behavior |
|---|---|
| The keyboard | `button`, `link`, `details` and the input elements are reached with Tab and used with Enter or Space. What is put together from them, such as tabs, is [written in the program](#keyboard) |
| [A move](../routing/navigation.md) to another page | The `title` of the page is read aloud, or its first `heading` where the title stays the same. The next Tab starts at the top of the page, or of the [child page](../routing/nested.md) where its parent stays with the same `params`. An input element or a button that is on both pages keeps the focus, and a `navigate-replace` from there is not read aloud, so a field can move the app as the user types. One with [`auto-focus`](../forms/controls.md#auto-focus) gets the focus, and so does a `modal` that the page opens. A change of the query alone does none of this |
| [A move](../routing/navigation.md#paths) to a hash of the page (`#faq`) | The next Tab starts at the element with that `id`. It gets the focus where it takes one |
| [`modal`, `drawer`](../stdlib/overlays.md) and [`confirm`](../stdlib/effects.md#confirm) | The focus moves inside as they open, and Tab keeps it there. It goes back as they close. Escape closes them |
| [`confirm`](../stdlib/effects.md#confirm) | It is an `alertdialog`, which `title` names and `message` describes. The button for no has the focus first |
| [`toast`](../stdlib/effects.md#toast), the effect and the [`tile`](../stdlib/overlays.md#toast) | It is read aloud as it appears: one of the kind `"error"` at once, any other after what is being read. The page has two regions for this from the start, a `status` and an `alert`, and the text is written into one of them for a moment |
| [`error`](../forms/validation.md#error) | It is read aloud as it appears, before anything else |
| A field with a [`bind`](../forms/binding.md) | [Once the user has finished with it](../forms/validation.md#error), it is read aloud as invalid while its value breaks a condition of the type. Its description is the `error` with the same place in `field` |
| [`icon`](../style/icons.md) | It is not read aloud |
| [Animation](../style/motion.md) | Nothing moves when the operating system is set to reduce motion |

## 7.3.3 Written in the Program {#keyboard}

Tabs, a menu, a tree and the like are put together from several elements. The program says what each of them is with [`role` and `aria`](../stdlib/props.md#html), and what the keyboard does with [`ui.key`](../stdlib/events.md#keys), [`auto-focus`](../forms/controls.md#auto-focus) and `tab-stop`. The [ARIA patterns](https://www.w3.org/WAI/ARIA/apg/patterns/) list the roles and the keys of each.

`tab-stop` is a `Bool`. Every element takes it but `modal`, `drawer` and `popover`.

| `tab-stop` | The Tab key | `auto-focus` and a press |
|---|---|---|
| left out | stops at a `button`, a `link`, a `details` and an input element alone | give the focus to these alone |
| `true` | stops at the element, whatever it is | give it the focus |
| `false` | passes the element by | give it the focus |

These tabs are one stop of the Tab key, the open one. The arrows choose the other, and the next Tab goes into the panel.

```kumiki fragment
slot open   : Int  = 0
slot by-key : Bool = false

tile TabBtn in=Int = button(text=if $1 == 0 then "Hours" else "Access") {
    at: $1,
    id: "tab-" + $1.show,
    role: "tab",
    aria-selected: $1 == open,
    aria-controls: "panel",
    tab-stop: $1 == open,
    auto-focus: by-key && $1 == open
}

tile Tabs  = row(TabBtn(0), TabBtn(1)) {role: "tablist", aria-label: "Visit"}
tile Panel = box(text(if open == 0 then "From 9:00 to 17:00" else "By the station")) {
    id: "panel", role: "tabpanel", aria-labelledby: "tab-" + open.show, tab-stop: true
}

reducer press on=ui.click(TabBtn) do= { open := $el.at; by-key := false }
reducer turn  on=ui.key(TabBtn, "ArrowLeft", "ArrowRight") do= { open := 1 - open; by-key := true }
```

- `by-key` is `true` once a key has chosen a tab, so that the page does not take the focus as it opens.
- An element with a `tab-stop` raises `ui.key`, `ui.focus` and `ui.blur`, and has the [state](../style/props.md#states) `focus`.
- A key pressed in an input element inside it, or in another element with a `tab-stop`, raises `ui.key` for the inner one alone. An `onKeyDown` takes the keys of both.
- Give an element with `tab-stop: true` a `role` and a name, since a screen reader stops at it too.
