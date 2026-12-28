---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

A scenario with a misspelt step key, an assertion of the wrong shape, or a script for an effect the app does not have is refused instead of passing.

`"expects"`, `{}` as a step, `"noErrors": false` and `"effects": {"sav": …}` used to be accepted, so a step printed `[ok]` having checked nothing. `kumiki run` and `kumiki_run_scenario` now report all of them at once, before the app is mounted, with the closest known name. `domIncludes`, `domExcludes`, `errorIncludes` and `actionErrorIncludes` also take a single text, which used to be read letter by letter or to end the run. A scenario that passed before can fail now; the message says what to change.
