---
"@kumikijs/compiler": patch
---

The argument of `Option.or` and `Result.or` is checked against the receiver's type, so `o.or(Some("text"))` on an `Option(Int)` is E0201.

Before, any value passed, and the call still answered the receiver's type, so an `Option(Int)` slot could hold a `Some("text")`. A program's own union that reads as an `Option` or a `Result` takes a value of the union there.

A receiver that leaves a type open, such as `[]`, `None` or `Err("x")`, takes it from the value the call places there: `[].push("a")` is a `List(Text)` and `Err("x").or(Ok("a"))` a `Result(Text, Text)`, so neither lands in a slot of another type. A second value is checked against the first, so `[].push(1).push(1.5)` is E0201 as `[1].push(1.5)` is; write `[].push(1.0).push(1.5)`.
