---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A slot read in a property-test, in its `invariant` or its `given.slots`, reads the trial's own slots instead of what the previous trial, test or `run-reducer` step left.
