---
"@kumikijs/cli": patch
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A slot named `__proto__` keeps its value in the running app, a server render and the page that hydrates it, a scenario's `state`, every kind of test and a `kumiki dev` hot update, and an `app theme` naming it follows its value, where before the app showed `{}` for it and tests saw no such slot.

The compiled slot table, the live values and each reducer write now hold the slot as an own entry, as do the runtime's mount, a hydrate (also when the client's initial value threw), `renderToString` and its snapshot, the test kit's resets, a reducer-test's report, an episode-test's `from-log` expectation, a scenario's state snapshot and the values a hot update keeps. A hydrate now takes only the snapshot's entries for slots the client declares, so a `__proto__` entry for a slot it does not declare no longer becomes the prototype of its live values.
