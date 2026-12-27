---
"@kumikijs/compiler": minor
---

A member read off a `Tuple` other than `.show` is E0108, instead of passing `check` and rendering `NaN` or nothing. Read its items with a `match` on a tuple pattern.

The same holds of the `Unit` value, which has no member but `.show` either.
