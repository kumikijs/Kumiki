---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

A scenario's scripted `value` is read by the type in the effect's `out=`, so it can be the JSON the server sends, and one that does not fit is refused.

A wrong shape went into the typed slots as it was, and the scenario passed or failed somewhere else. It is refused before the app is mounted now, with the effect and the position: `effects.load[0].value does not fit the out= of "load": expected Int at [0].id`. An `Option`, a union and a `Time` may be written as JSON has them, and a `Bytes` in Base64. The form with `_tag` keeps working. `compile()` takes `scriptedResults` for the readers this needs.
