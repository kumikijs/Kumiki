---
"@kumikijs/compiler": patch
---

A `for`, `match`, `let` or parameter named like a `fn` no longer breaks calls to that `fn`, which failed at run time with "is not a function".
