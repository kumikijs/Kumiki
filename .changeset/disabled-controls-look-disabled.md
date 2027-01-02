---
"@kumikijs/runtime": patch
---

A control that is disabled looks it under a theme: it is dimmed, has the pointer of what cannot be pressed, and does not change under it.

The theme gave a `button`, an `input`, a `textarea` and a `select` the same colors whether they were disabled or not, which took away the grey text that the browser has for one. A tile with a `disabled: {…}` block looks as that says, and is not dimmed on top of it.
