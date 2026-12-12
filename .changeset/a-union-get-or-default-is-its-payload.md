---
"@kumikijs/compiler": patch
---

On a program's own union that reads as an `Option` or a `Result`, `get-or`'s default must now be a value of the `Some` or `Ok` payload, so `reading.get-or("none")` on `type Reading = Some(Int) | None` is an `E0201` type mismatch instead of putting text in an `Int` slot.
