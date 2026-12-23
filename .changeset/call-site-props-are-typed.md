---
"@kumikijs/compiler": patch
---

A builtin prop written on a user tile is held to the type it has on the element the tile renders, so `SaveBtn(disabled="true")` over a `button` is E0201 instead of leaving the button enabled.
