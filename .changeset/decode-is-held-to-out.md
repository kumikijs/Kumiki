---
"@kumikijs/compiler": minor
---

`check` reports an effect whose `out=` cannot take what its request's `decode` delivers, such as a `Text` where bytes arrive (E0310).

A read of storage, session storage or IndexedDB by key must declare an `Option`, an IndexedDB query a `List`, and a write or a remove `Unit`. An `out=` holding an `EffectId` or a `Decoder` on those capabilities, or on an HTTP request, is E0204.
