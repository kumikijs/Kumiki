---
"@kumikijs/compiler": patch
---

A `map` whose receiver or declared place is a program's own union that reads as an `Option`, such as `type Maybe(T) = Some(T) | None`, has each answer read against the payload type as a `map` between `Option`s does, so `a := v.map(Blue("x"))` into a `Maybe(Color)` is E0201 at `"x"`.

Before, the reading ran only when both sides were a `List` or both an `Option`,
so on such a union a variant's payload went unchecked and a number literal
headed for a `Float` was judged as an `Int` (E0217). The `map`'s own result
type is still not compared with the place it lands in (errors.md).
