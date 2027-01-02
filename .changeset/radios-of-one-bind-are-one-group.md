---
"@kumikijs/runtime": patch
"@kumikijs/compiler": patch
---

`radio`s with the same `bind` and no `group` are one group: Tab stops once at them, the arrow keys move among them, and a screen reader says how many there are.

Each was a Tab stop of its own once the app had started. The name that makes them a group is left out of what a form sends. `required` on such a `radio` is now checked at the submit, and W0226 is for a `radio` with neither a `group` nor a `bind`.
