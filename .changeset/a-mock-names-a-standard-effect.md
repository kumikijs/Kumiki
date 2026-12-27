---
"@kumikijs/compiler": minor
---

A test's `mocks` can name a standard effect, such as `toast` or `log`, so the reducers that run on its result can be tested.

`mocks = {log: ok(())}` was E0104, `Mock targets undefined effect "log"`, in a reducer-test and an episode-test alike, since only the program's own declarations were looked up. A mock's value is held to what the standard effect answers, `Unit`: `mocks = {log: ok("done")}` is E0201.
