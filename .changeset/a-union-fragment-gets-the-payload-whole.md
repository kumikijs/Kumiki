---
"@kumikijs/compiler": patch
---

A fragment passed to `map` or `filter` on a program's own union that names `Some` or `Ok` is handed that variant's payload whole, as over an `Option` or a `Result`, so `p.map($1)` on `Some([1, 2])` is `Some([1, 2])`, not `Some(1)`.

Before, the checker decided no shape for such a fragment, and the lowering took
any payload that was a List of two items apart into `$1` / `$2`. `$1` now has
the payload's type there, and in `flat-map` and `map-err` (the `Err`'s payload)
too, so a fragment that misuses it is reported as it is over an `Option` or a
`Result`, and a `$2` in a `map` or `filter` is E0103 (stdlib.md).
