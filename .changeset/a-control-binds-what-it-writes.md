---
"@kumikijs/compiler": minor
---

A `textarea` or an `editable` bound to anything but a `Text`, and a `slider` bound to anything but an `Int` or a `Float`, are E0226, instead of writing a value the slot's type does not have.

`editable(bind=n)` on an `Int` slot left it holding `"41"`, so `n + 1` rendered `411`. A `slider` bound to an `Int` takes an `Int` for `min` and `step` for the same reason: `step=0.5` wrote `2.5` into the slot.
