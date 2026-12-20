---
"@kumikijs/compiler": patch
---

A `map` whose receiver and declared place are each an `Option` or a program's own union that reads as one, such as `type Maybe(T) = Some(T) | None`, now reads each answer against the payload type as a `map` between `Option`s does, so with `type Color = Red | Blue(Int)`, `a := v.map(Blue("x"))` from a `Maybe(Int)` into a `Maybe(Color)` is E0201 at `"x"`.

Before, the reading ran only when both sides were a `List` or both an `Option`,
so with such a union on either side a variant's payload went unchecked, a number
literal headed for a `Float` was judged as an `Int` (E0217), and a `parse` that
skips a refinement the payload carries went unreported (E0242). A union mapped
into a `List`, or one that reads as a `Result`, is still not read, and the
`map`'s own result type is still not compared with the place it lands in
(errors.md).
