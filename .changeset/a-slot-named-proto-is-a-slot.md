---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A slot named `__proto__` keeps its value in the running app, a server render's snapshot, a scenario's `state` and every kind of test, where before the app showed `{}` for it and tests saw no such slot.

The compiled slot table, the live values and each reducer write now hold the slot as an own entry, as do the runtime's mount, `renderToString` and its snapshot, the test kit's resets, a reducer-test's report, an episode-test's `from-log` expectation and a scenario's state snapshot.
