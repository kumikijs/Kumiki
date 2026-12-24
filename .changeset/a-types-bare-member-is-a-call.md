---
"@kumikijs/compiler": patch
---

A member written without parentheses on a type's name is its call with no arguments: `NoteId.fresh` mints an id, and `Stamp.now` on a `type Stamp = nominal Time` is E0116 instead of a read of nothing that passed `check`. Parentheses round the name change nothing, so `(None).get-or(1)` is the E0116 that `None.get-or(1)` is.
