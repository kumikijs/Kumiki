---
"@kumikijs/compiler": patch
---

`now()`, `true()` and `false()` are reported at the `(` as a value keyword that takes no parentheses wherever the keyword may be written, a tile's `scroll-restoration` and a property-test's `shrink` included, instead of as `Expected a definition keyword` or an unexpected `(`.

`null()` gets the same parse error, which also says `null` is not a value.
