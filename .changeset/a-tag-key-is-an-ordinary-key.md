---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `Set(Text)` holding `"_tag"` now lists it in `to-list`, and a `Map(Text, _)` with a `"_tag"` key is filtered and mapped entry by entry instead of being read as an `Option` or a `Result`.

The compiler now hands the runtime a key kind for every Map and Set receiver, Text keys included, so `filter`, `map` and `to-list` tell a Map or Set from an Option by its type. A receiver whose type the checker cannot decide is still read by its shape.
