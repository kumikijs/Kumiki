---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

`required` now works on `textarea`, `select`, `check`, `radio` and `switch` and `auto-focus` on every control, not only on `input`, and an `input` takes `min`, `max`, `step` and `pattern`.

- A form without `novalidate=true` no longer submits while one of those `required` controls is empty.
- `auto-focus` focuses the control each time it appears, including when the `modal`, `drawer` or `popover` it is in opens.
- An `input` bound to a `Float` accepts any number unless it gives its own `step`. Before, the browser refused one that is not whole.
- A `slider` follows its slot while it holds the focus, and stays under the pointer only while it is dragged.
- A `select` shows its `placeholder` whenever none of its options has its value.
- `kumiki check` warns (W0226) about a `required` `radio` with no `group`, which no browser asks about.
- `kumiki check` reports `required`, `placeholder` and `auto-complete` as unread (W0222) on a control that has no use for them.
- A host renderer reads `required` and `auto-focus` of an `input` from the node's `props` (`required`, `auto_focus`), as it does for the other controls. The node's own `required` and `autoFocus` are gone.
