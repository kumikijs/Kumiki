---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A test expectation that holds whatever happens is an error: `no-panics` and `no-errors` take only `true` (E0718, or E0201 for a value that is not a `Bool`), and `expect.panic` may not be the empty text.
