---
"@kumikijs/compiler": patch
---

On a program's own union that reads as an `Option` or a `Result`, `.get` given an argument is now E0213, as it is on that `Option` or `Result`, instead of passing `check` and looking the argument up as a `List` index or a `Map` key.
