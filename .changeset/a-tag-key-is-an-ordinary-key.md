---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `Set(Text)` holding `"_tag"` now lists it in `to-list`, and a `Map(Text, _)` with a `"_tag"` key is filtered and mapped entry by entry instead of being read as an `Option` or a `Result`.

The compiler now hands the runtime a key kind for `keys`, `entries`, `filter`, `map` and `to-list` on a Map or Set whose type it decides, Text keys included, so `filter`, `map` and `to-list` tell a Map or Set from an Option by its type. A receiver whose type the checker cannot decide, such as the result of `Map.map` or `List.fold`, is still read by its shape.
