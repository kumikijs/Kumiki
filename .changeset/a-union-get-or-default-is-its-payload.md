---
"@kumikijs/compiler": patch
---

On a program's own union read as an `Option` or `Result`, `get-or`'s default must now be a value of the `Some` or `Ok` payload, so `reading.get-or("none")` on `Some(Int) | Pending` is an `E0201` type mismatch instead of putting text in an `Int` slot.
