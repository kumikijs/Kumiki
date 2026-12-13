---
"@kumikijs/compiler": patch
---

A fragment passed to `map` or `filter` on a program's own union that reads as an `Option` or a `Result`, such as `type Pair = Some(List(Int)) | None`, is handed the payload whole, as over that `Option` or `Result`, so `p.map($1)` on `Some([1, 2])` is `Some([1, 2])`, not `Some(1)`.

Before, the checker decided no shape for such a fragment, and the lowering took
any payload that was a List of two items apart into `$1` / `$2`. `$1` now has
the payload's type there, and in `flat-map` and `map-err` (the `Err`'s payload)
too, so passing it where another type is wanted is E0201, and a `$2` in a `map`
or `filter` is E0103 unless the payload is a `Tuple(A, B)`, which is still taken
apart (stdlib.md).
