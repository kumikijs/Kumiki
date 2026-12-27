---
"@kumikijs/compiler": patch
---

A member written without parentheses on a type's name is its call with no arguments: `NoteId.fresh` mints an id, and `Stamp.now` on a `type Stamp = nominal Time` is E0116 instead of a read of nothing that passed `check`. On the name of a tag with no payload, a member with an argument list is the value's, as it is on `(None)`: `None.or(Some(1))` and `Red.show()` were E0116 and E0117.
