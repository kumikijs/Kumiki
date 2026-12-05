---
"@kumikijs/compiler": patch
---

A property-test's chained `.run-reducer(r)` now has to start from the state a `run-reducer` step answers: a receiver such as `n.run-reducer(inc)` with `n: Int` is E0201 at check, where it used to run the reducer from the slots' declared defaults.
