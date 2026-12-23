---
"@kumikijs/compiler": patch
---

A `select`'s options are held to the slot it binds, so an option whose `value` is not of the slot's type is E0201 instead of being written into it.
