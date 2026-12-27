---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

Content written on an `editable` that has a `bind=` (`editable(bind=name, "init")`) is E0129, since the field shows the slot and never renders it, and `kumiki fix` removes it unless it is written in the `{ … }` block.
