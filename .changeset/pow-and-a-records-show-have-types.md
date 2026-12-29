---
"@kumikijs/compiler": minor
---

`n.pow(2)` is a `Float`, as `/` is, and `.show` without parentheses is a `Text` on a record too, so storing either in a slot of another type is `E0201` instead of passing `check`.

A `pow` written into an `Int` slot takes `.to-int` or `.round`: `area := side.pow(2).to-int`.
