---
"@kumikijs/compiler": patch
---

The argument of `Option.or` and `Result.or` is checked against the receiver's type, so `o.or(Some("text"))` on an `Option(Int)` is E0201.

Any value passed before, and the call still claimed the receiver's type, so an `Option(Int)` slot held a `Some("text")`. A program's own union that reads as an `Option` or a `Result` takes a value of the union there.
