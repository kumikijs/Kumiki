---
"@kumikijs/compiler": patch
---

A member written without parentheses on a type's name is its call with no arguments: `NoteId.fresh` mints an id, and `Stamp.now` on a `type Stamp = nominal Time` is E0116 instead of a read of nothing that passed `check`. A tag with no payload is its value there, so `None.or(Some(1))` and `Red.show()` read the value's member as `(None).or(Some(1))` does, where they were E0116 and E0117.
