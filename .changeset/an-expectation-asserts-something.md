---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

An `episode-test`'s `no-panics` and `no-errors` take only `true` (E0718, or E0201 for a value that is not a `Bool`), and a `reducer-test`'s `expect.panic` may not be the empty text, which any panic would match: `""` is E0718, and an expression that evaluates to it fails the test.
