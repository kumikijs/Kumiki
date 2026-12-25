---
"@kumikijs/compiler": patch
---

`check` reports a payload bind written as a variant, `Wrap(Red)` in a `match` or `on=load.ok(None, _)` in a trigger, as E0130: such a bind only names the payload, so `Wrap(Red)` matched every `Wrap` and the trigger ran on every `ok`.
