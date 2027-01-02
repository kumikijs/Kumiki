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
| `modal` | In the middle of the window, over everything else | out of reach, dimmed, and does not scroll |
| `drawer` | At the left or the right of the window, from top to bottom, over everything else | out of reach, dimmed, and does not scroll |
| `popover` | Next to the container it is written in, over the rest of the page | within reach |

Of several that are open, the one that opened last is uppermost. This holds whatever `z-index`, `transform` or `overflow` the tiles around them have.

| Element | Prop | Type | Meaning |
|---|---|---|---|
| all | `open` | `Bool` | `true` shows it |
| all | `onClose` | a `reducer` | Runs when the user tries to close it ([Closing](#closing)) |
| all | `title` | `Text` | A heading at the top, which also names it for screen readers |
| `drawer` | `side` | `Text` | `"left"`, the default, or `"right"` |
| `popover` | `placement` | `Text` | Where it comes up ([Placement](#placement)). Left out, it is laid out like any other tile |

This shows a menu below a button.

```kumiki fragment
slot open : Bool = false

tile MenuBtn = button(text="Menu")
tile Menu    = box(
                 MenuBtn,
                 popover(link("Settings", to="/settings")) {open: open, placement: "bottom", onClose: toggle})

reducer toggle on=ui.click(MenuBtn) do= open := not open
```

### Placement {#placement}

The `placement` of a `popover` names a side of its container, and the edge that the two line up at.

| `placement` | Side | Lines up at |
|---|---|---|
| `"top"`, `"bottom"` | above, below | the left edge |
| `"top-end"`, `"bottom-end"` | above, below | the right edge |
| `"left"`, `"right"` | to the left, to the right | the top edge |
| `"left-end"`, `"right-end"` | to the left, to the right | the bottom edge |

Where it would cross an edge of the window, it lines up at the other edge of its container or goes to the opposite side.

### Look {#look}

The style props, the `id`, the `class` and the `aria` of the three are those of the panel. They leave the dimming of the page behind it as it is.

| Element | Width | Padding |
|---|---|---|
| `modal` | `32rem`, or what leaves 16px free on each side | `24px` |
| `drawer` | `20rem`, or 85% of a narrow window | `24px` |
| `popover` | as its content needs | `12px` |

Content that is higher than the window scrolls inside the panel. This is how a `modal` of another width and color is written.

```kumiki fragment
slot asking : Bool = true

tile Sure = modal(text("This cannot be undone.")) {title: "Delete?", open: asking, w: 300, bg: "#ffeeee"}
```

### Closing {#closing}

The program closes them. When the user tries to, the `onClose` reducer runs, and the element stays open unless the reducer changes the value of `open`.

| The user | What runs |
|---|---|
| presses Escape | `onClose`, for the uppermost alone |
| presses outside it | `onClose` |
| presses inside it | nothing |

### Focus {#focus}

As a `modal` or a `drawer` opens, the focus moves to the first control in it, or to the one with [`auto-focus`](../forms/controls.md#common). The Tab key stays inside. As it closes, the focus goes back to where it was.

A `popover` leaves the focus where it is as it opens. When it closes with the focus inside it, the focus goes back to where it was before it opened.

## 2.6.2 `tooltip` {#tooltip}

`tooltip` explains the control in it. Its `text` shows while the pointer is on the control, and while the keyboard has the focus there. Escape hides it.

| Prop | Type | Meaning |
|---|---|---|
| `text` | `Text` | The explanation |
| `placement` | `Text` | The side it shows at: `"top"`, the default, `"bottom"`, `"left"` or `"right"`. Where it would cross an edge of the window, it shows at the opposite side |

A screen reader reads the text as the description of the control, whose name stays as it is. Around something that is no control, or a control that is disabled, the `tooltip` takes the focus itself. Around an icon or an image without a name, the text is the name.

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
