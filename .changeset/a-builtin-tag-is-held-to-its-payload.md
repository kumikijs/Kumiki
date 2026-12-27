---
"@kumikijs/compiler": minor
---

`Some`, `Ok` and `Err` written without their payload are now E0213 where no type is declared, such as a `match` subject, a `let` or an operand, instead of passing `check` with a value that has nothing in it.

A tag of a program's own union with the same name is still counted by that union: with `type Health = Ok | Down`, a bare `Ok` is accepted.
