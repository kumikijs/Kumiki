---
"@kumikijs/compiler": minor
---

A `fold` that starts from `{}` now has a type: the one declared where it lands, or else what its fragment uses `$1` as, so a wrong key or value is reported and `Int` keys read back as `Int`; `{}` as an operand of arithmetic is an error.

Where nothing says whether the `{}` is a Map, a Set or a record, `check` reports the new E0246 and names the fix, starting from a `fn empty() -> Map(Text, Int) = {}`.
