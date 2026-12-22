---
"@kumikijs/compiler": patch
---

An `input` bound whole to a union that reads as an `Option` or a `Result`, such as `type Pick = Some(Int) | None`, now gets the E0226 hint to bind its payload with `.get`, as an `Option` bound whole does

The check gave the hint only to a type written as `Option(…)` or `Result(…)`. It now asks whether
the union reads as one of the two, the same reading `.get` on it already uses.
