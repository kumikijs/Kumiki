---
"@kumikijs/compiler": patch
---

On a program's own union that names `Some` or `Ok`, a member's result now has the type it has over the matching `Option` or `Result`, so `label := reading.get-or(0)` into a `Text` slot is E0201 `Expected Text but got Int` instead of passing `check`.

`get`, `get-or` and `get-err` give the payload, `is-some` / `is-none` / `is-ok` / `is-err` a `Bool`, `to-list` a `List` and `to-option` an `Option`; `filter`, `or` and `flat-map` give the union itself.
