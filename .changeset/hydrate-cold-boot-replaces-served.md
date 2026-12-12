---
"@kumikijs/runtime": minor
---

`hydrate` given a snapshot of another version now boots cold in place of the served markup instead of adding a second tree after it, and `mount` takes `served: true` to boot cold over served markup the same way.
