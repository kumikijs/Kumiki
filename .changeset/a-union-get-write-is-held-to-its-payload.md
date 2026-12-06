---
"@kumikijs/compiler": patch
---

A write through `.get` on a program's own union that names `Some` or `Ok` is now held to that variant's payload type, as on an `Option` or `Result`, so `pick.get := "x"` on `Some(Int) | Skip` is E0201 instead of passing `check`.

Each step after `.get` is held to the payload's own type too, and a payload that declares a field named `get` is written as that field: `job.get.get := 5` on `Ok({get: Int}) | Fail` used to replace the whole payload with `5`.
