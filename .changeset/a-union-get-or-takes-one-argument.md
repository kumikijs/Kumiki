---
"@kumikijs/compiler": patch
---

On a program's own union that names `Some` or `Ok`, `get-or` given a key and a default is now E0213, as it is on the `Option` or `Result` the union is read as, instead of passing `check` and answering the default from a `Some` or an `Ok`.
