---
"@kumikijs/runtime": patch
---

A `navigate` emitted while an app starts, by `app.init` or an `app.start` reducer, runs the `route.enter` reducers of the route it lands on once; it used to run them a second time after `app.start`.
