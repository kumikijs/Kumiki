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
| The keyboard | `button`, `link` and the input elements are reached with Tab and used with Enter or Space |
| [A move](../routing/navigation.md) to another page | The `title` of the page is read aloud, or its first `heading` where the title stays the same. The next Tab starts at the top of the page, or of the [child page](../routing/nested.md) where its parent stays. An input element or a button that is on both pages keeps the focus. One with [`auto-focus`](../forms/controls.md#auto-focus) gets it. A change of the query alone does none of this |
| [A move](../routing/navigation.md#paths) to a hash of the page (`#faq`) | The next Tab starts at the element with that `id`. It gets the focus where it takes one |
| [`modal`, `drawer`](../stdlib/overlays.md) and [`confirm`](../stdlib/effects.md#confirm) | The focus moves inside as they open, and Tab keeps it there. It goes back as they close. Escape closes them |
| [`confirm`](../stdlib/effects.md#confirm) | It is an `alertdialog`, which `title` names and `message` describes. The button for no has the focus first |
| [`toast`](../stdlib/effects.md#toast), the effect and the [`tile`](../stdlib/overlays.md#toast) | It is read aloud as it appears: one of the kind `"error"` at once, any other after what is being read. The page has two regions for this from the start, a `status` and an `alert`, and the text is written into one of them for a moment |
| [`error`](../forms/validation.md#error) | It is read aloud as it appears, before anything else |
| A field with a [`bind`](../forms/binding.md) | [Once the user has finished with it](../forms/validation.md#error), it is read aloud as invalid while its value breaks a condition of the type. Its description is the `error` with the same place in `field` |
| [`icon`](../style/icons.md) | It is not read aloud |
| [Animation](../style/motion.md) | Nothing moves when the operating system is set to reduce motion |
