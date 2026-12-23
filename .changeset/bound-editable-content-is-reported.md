---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

Content written on an `editable` that has a `bind=` (`editable(bind=name, "init")`) is E0129, since the field renders the slot and drops it, and `kumiki fix` removes it.
