---
"@kumikijs/compiler": patch
---

On a program's own union that reads as an `Option` or a `Result`, `get-or`'s default must now be of the `Some` or `Ok` payload's type, so `reading.get-or("none")` on `type Reading = Some(Int) | None` is an `E0201` type mismatch instead of handing back text where an `Int` is typed.

The default is also built as a value of that type, as it is on the built-in `Option` or `Result`: on `type Res = Ok(Set(Int)) | Err(Text)`, `v.get-or([1, 1])` from an `Err` is a `Set` of one member, where it was a list of two.
