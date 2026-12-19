---
"@kumikijs/compiler": patch
---

A capitalised effect written with empty parentheses in a reducer-test's `expect.effects` (`Audit()`) is now a call with no arguments, so on an effect that takes an argument it is E0213, as `persist()` is, where before it was read as `Audit` and matched any argument.

The parser builds `Audit()` and `Audit` as the same `Variant`, so it now marks the one written with parentheses, and the `expect.effects` reader takes that mark as a call. Every other position still reads `Name()` as `Name`.
