---
"@kumikijs/compiler": patch
---

A property-test's chained `.run-reducer(name)` now has to start from a whole state, as a `run-reducer` step answers it: a receiver such as `n.run-reducer(inc)` with `n: Int`, `{}`, a record that leaves a slot out, or an `if` / `match` branch that is no state is E0201 at check, where it used to run the reducer from the slots' declared defaults.

A record that writes the whole table is checked as a `given.slots` seed is, so a `Set` slot written as a list literal and a `route` that names only some of its fields are accepted there.
