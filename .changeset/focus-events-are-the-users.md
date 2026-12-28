---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `ui.blur`, `ui.focus` or `ui.change` reducer no longer runs because a render removed, moved or redrew the focused control, so Escape in an inline edit cancels it, and a render asked for during another one follows it instead of breaking the page.
