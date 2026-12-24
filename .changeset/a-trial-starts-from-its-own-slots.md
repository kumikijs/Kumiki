---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A slot read in a property-test's `invariant` now reads the trial's own slots, and one read in its `given.slots` reads the slot's declared value, instead of what the previous trial, test or `run-reducer` step left.
