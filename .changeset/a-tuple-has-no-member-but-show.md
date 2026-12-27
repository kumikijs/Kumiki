---
"@kumikijs/compiler": minor
---

A member read off a `Tuple` other than `.show` is E0108, instead of passing `check` and rendering `NaN` or nothing. Read its items with a `match` on a tuple pattern.

The same holds of the `Unit` value, which has no member but `.show` either.

`Tuple` takes at least two type arguments (E0210). A tuple of one item had no literal that writes it and no pattern that reads its item, so `Tuple(Int)` is written `Int`, or `List(Int)` where a JSON array of one is decoded.
