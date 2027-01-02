# 2.6 Overlays {#overlays}

This page defines the elements that come up over the rest of the page, and the ones that open and close.

```kumiki fragment
slot confirming : Bool = false

tile DeleteBtn = button(text="Delete")
tile CancelBtn = button(text="Cancel")

tile Dialog = modal(text("This cannot be undone."), CancelBtn)
                {title: "Delete?", open: confirming, onClose: close}

reducer ask   on=ui.click(DeleteBtn) do= confirming := true
reducer close on=ui.click(CancelBtn) do= confirming := false
```

## 2.6.1 `modal`, `drawer` and `popover` {#opening}

These three are shown only while `open` is `true`.

| Element | Where it comes up | The rest of the page |
|---|---|---|
| `modal` | In the middle of the screen, over everything else | out of reach |
| `drawer` | At the left or the right of the screen, from top to bottom | within reach |
| `popover` | Next to the container it is written in | within reach |

| Element | Prop | Type | Meaning |
|---|---|---|---|
| all | `open` | `Bool` | `true` shows it |
| all | `onClose` | a `reducer` | Runs when the user tries to close it ([Closing](#closing)) |
| all | `title` | `Text` | A heading at the top, which also names it for screen readers |
| `drawer` | `side` | `Text` | `"left"`, the default, or `"right"` |
| `popover` | `placement` | `Text` | The side it comes up on: `"top"`, `"bottom"`, `"left"` or `"right"`. Left out, it is laid out like any other tile |

This shows a menu below a button.

```kumiki fragment
slot open : Bool = false

tile MenuBtn = button(text="Menu")
tile Menu    = box(
                 MenuBtn,
                 popover(link("Settings", to="/settings")) {open: open, placement: "bottom", onClose: toggle})

reducer toggle on=ui.click(MenuBtn) do= open := not open
```

### Closing {#closing}

The program closes them. When the user tries to, the `onClose` reducer runs, and the element stays open unless the reducer changes the value of `open`.

| The user | `modal` | `drawer`, `popover` |
|---|---|---|
| presses Escape | `onClose`, for the uppermost alone | `onClose`, for the uppermost alone |
| presses outside it | `onClose` | `onClose` |
| presses inside it | nothing | nothing |

### Focus {#focus}

As a `modal` opens, the focus moves to the first control in it, or to the one with [`auto-focus`](../forms/controls.md#common). As it closes, the focus goes back to where it was.

A `drawer` and a `popover` leave the focus where it is as they open. When one closes with the focus inside it, the focus goes back to where it was before it opened.

## 2.6.2 `tooltip` {#tooltip}

`tooltip` shows its `text` while the pointer is on its content.

| Prop | Type | Meaning |
|---|---|---|
| `text` | `Text` | The explanation |
| `placement` | `Text` | The value of the attribute `data-placement`, for CSS that places it |

```kumiki fragment
tile Help = tooltip(icon(name="info")) {text: "Your address is not made public"}
```

## 2.6.3 `details` {#details}

`details` shows and hides its content each time its heading is pressed. The browser does this, so it needs no reducer.

| Prop | Type | Meaning |
|---|---|---|
| `summary` | `Text` | The heading, which is always shown |
| `open` | `Bool` | `true` has it open from the start |

```kumiki fragment
tile Faq = details(text("Yes, within 7 days.")) {summary: "Can I return it?"}
```

## 2.6.4 `toast` {#toast}

`toast` is the box of a short notice. It stays for as long as it is rendered. For a notice that goes away by itself, use the [`toast` effect](./effects.md#toast).

| Prop | Type | Meaning |
|---|---|---|
| `text` | `Text` | The text of the notice |
| `kind` | `Text` | `"info"`, `"success"`, `"warn"` or `"error"`, written as the attribute `data-level` |
