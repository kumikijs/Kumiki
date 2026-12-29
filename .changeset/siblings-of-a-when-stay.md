---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `when`, an `if`, a `match` or a `for` that comes or goes leaves the elements of its siblings in place with no `{key: …}` written, so a field keeps its caret, its undo history and the word being composed in it, and a button keeps the focus.
