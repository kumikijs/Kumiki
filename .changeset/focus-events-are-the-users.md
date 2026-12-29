---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `ui.blur`, `ui.focus` or `ui.change` reducer no longer runs because a render removed, moved or redrew the focused control, so Escape in an inline edit cancels it, and a render asked for during another one follows it instead of breaking the page.

What was typed in a field that a render draws again stays in it, and its `ui.change` runs once in every browser, when the user leaves the field or presses Enter in it.
