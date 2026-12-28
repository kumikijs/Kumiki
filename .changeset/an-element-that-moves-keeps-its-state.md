---
"@kumikijs/runtime": minor
---

An element made with `defineKumikiElement` keeps its app when it is moved in the page, and disposing an app runs its `app.stop` reducers.

An element put elsewhere in the task that takes it out, as a framework does with a list it reorders,
used to start over with new slots. It now goes on, with `moveBefore` as well, and one that stays out
is disposed when that task is over instead of at once. `app.stop` used to run only as the page
closed; it now also runs as the first step of `dispose`.
