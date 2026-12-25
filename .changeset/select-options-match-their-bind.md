---
"@kumikijs/compiler": patch
---

A `select`'s options are held to the slot it binds, so `kumiki check` reports an option whose `value` the slot cannot take, instead of the select writing it into the slot.
