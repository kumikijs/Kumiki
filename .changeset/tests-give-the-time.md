---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

A test and a scenario can state the time, the next values of `random()` and the next IDs of `fresh()`, so a program that reads them gives the same result on every run.

`given` of a `reducer-test`, a `tile-test` and a `property-test` takes `time`, `random` and `fresh`, and so does a scenario, beside its `steps`. In a scenario with a `time`, the time stands still and `wait` moves it on without waiting: timers, debounces, retries, toasts and scripted results fall due in order, and one `wait` can be up to 24 days long.
