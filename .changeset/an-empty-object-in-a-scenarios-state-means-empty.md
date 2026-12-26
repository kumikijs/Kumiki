---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

`{}` in a scenario's `expect.state` matches only an empty `Map`, `Set` or `List`.

`"state": {"todos": {}}` reads as a check that `todos` is empty and passed whatever it held, since an object is matched by the keys it names. A step that meant only that the slot holds some value fails now; name an entry of it instead.
