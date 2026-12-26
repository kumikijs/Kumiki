---
"@kumikijs/runtime": minor
---

A `.browser.json` fixture may use the `key` and `hover` actions, which the browser tier runs as a real key press and a real pointer move.

They were scenario-tier actions, refused at the browser tier by name, so a fixture that pressed a key could not be moved up a tier. `validateScenario(scenario, "browser")` now accepts both, and every action of `Action` is one of `BrowserAction`.
