---
"@kumikijs/compiler": patch
---

An `input` bound through `.get` on a program's own union that names `Some` or `Ok` now reads its text as the payload's type, so a number field over `Some(Int)` stores an `Int` instead of the text typed.

With `type Pick = Some(Int) | Skip`, `input(type="number", bind=p.get)` wrote
`Some("4")` for `4`, so `p.get-or(0) + 1` showed `41`, though the program
passed `check`. The build now reads the union as the `Option` or `Result` it
names when it picks a bound input's reading, as the checker does (forms.md).
A union that names both `Some` and `Ok` is read as neither.
