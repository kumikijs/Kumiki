---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

A scenario can check where the app is and what it sent: `state` reads `route`, and the new `emits` lists the effects that ran in the step.

`"state": { "route.path": "/login" }` reads `path`, `pattern`, `params`, `query`, `query-all` and `hash`, in `.browser.json` fixtures too. `"emits": ["save"]` or `[{ "effect": "save", "input": { "id": 1 } }]` names every effect that ran, in order, with the parts of the input that matter, and `[]` says that none did. A failure prints what ran. The `effects` of a scenario may also script a standard effect such as `toast`, as the spec says; that was refused as an effect the app does not have.
