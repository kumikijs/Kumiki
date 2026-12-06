---
"@kumikijs/compiler": patch
---

On a program's own union that names `Some` or `Ok`, `.get` given an argument is now E0213, as it is on the `Option` or `Result` the union is read as, instead of passing `check` and looking the argument up as a `List` index or a `Map` key.
