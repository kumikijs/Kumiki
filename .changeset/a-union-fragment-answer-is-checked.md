---
"@kumikijs/compiler": patch
---

A fragment's answer is checked over a program's own union that reads as an `Option` or a `Result`, such as `type Score = Some(Int) | None`: a `filter` predicate answers a `Bool`, so `score.filter($1 + 1)` is E0201 `Expected Bool but got Int`, and a `flat-map` fragment answers the union itself.

Before, the checker looked a fragment's answer up only for the stdlib receivers,
so on such a union a `filter` predicate and a `flat-map` fragment were checked
against nothing. A `flat-map` fragment over the union answers the union, not an
`Option` or a `Result`, since its `None` / `Err` is handed back as it is; a type
argument only the `Some` / `Ok` payload holds is the fragment's to choose
(stdlib.md).
