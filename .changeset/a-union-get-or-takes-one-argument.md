---
"@kumikijs/compiler": patch
---

On a program's own union that reads as an `Option` or a `Result`, `get-or` given a key and a default is now E0213, as it is on that `Option` or `Result`, instead of passing `check` and answering the default from a `Some` or an `Ok`.
