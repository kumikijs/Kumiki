---
"@kumikijs/compiler": patch
---

A write through `.get` on a program's own union that reads as an `Option` or a `Result` is now held to the `Some` or `Ok` payload's type, as on that `Option` or `Result`, so `pick.get := "x"` on `type Pick = Some(Int) | None` is E0201 instead of passing `check`.

Each step after `.get` is held to the payload's own type too, and a payload that declares a field named `get` is written as that field: `job.get.get := 5` on `Ok({get: Int}) | Err(Text)` used to replace the whole payload with `5`.
