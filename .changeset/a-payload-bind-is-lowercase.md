---
"@kumikijs/compiler": patch
---

`check` reports a payload bind written as a variant, `Wrap(Red)` in a `match` or `on=load.ok(None, _)` in a trigger, as E0130: it only names the payload, so it matched every `Wrap`.
