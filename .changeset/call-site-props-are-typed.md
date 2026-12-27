---
"@kumikijs/compiler": patch
---

A prop such as `disabled` or `alt` written on a user tile is held to the type it has on the element the tile renders at its root, so `SaveBtn(disabled="true")` over a `button` is E0201 instead of leaving the button enabled.

These are `disabled`, `readonly`, `auto-complete`, `novalidate`, `loading`, `level`, `external` and `alt`. A prop a builtin reads from its own call, such as `value` or `open`, is still data of any type for a reducer's `$el`.
