---
"@kumikijs/compiler": minor
---

A whole number past 9007199254740991 at an `Int` of `Decoder.Json(T)` fails the decode with its position, where it was read as another number.

An id sent as a 64-bit number decoded to that of another record. The keys of a `Map(Int, …)` and the values read from storage are held to the same range.
