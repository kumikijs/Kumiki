---
"@kumikijs/compiler": minor
---

The arguments of `min` / `max` / `clamp` / `pow`, of the `Duration` and `Bytes` constructors and of `panic` in an expression are type-checked, and `find`'s predicate has to answer a `Bool`, so an `Option` or a `Text` there is `E0201` instead of a stored `NaN`.

`min`, `max` and `clamp` take a number `<` compares the receiver with: on a `Cents`, a literal, another `Cents` or a `Float`, and not a `Yen`.
