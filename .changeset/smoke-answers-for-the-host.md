---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

`kumiki smoke` passes an app that uses a capability of its own, and an `app.effects.json` beside it can answer its effects.

Smoke mounts the app with no providers, so an effect on a capability registered in `kumiki.caps.json` failed there whatever the app did, unless it had an `.err` reducer that hid the failure in production too. The effect waits now, and the output names it. The file has the form of a scenario's `effects`, and a name the program does not have, or a value of another type, is refused. `smokeSource()` takes `fixturesOf` in place of `httpFixtureOf`.
