---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

A scenario step can assert `boundaryFired`, whether an `error-boundary` caught a panic since the previous step.

A caught panic is no error, so `noErrors` passes on it and only the fallback's own words told it from a tile that never broke. `kumiki run` and `kumiki_run_scenario` print each caught panic under its step, a step result carries them as `caughtPanics`, and a host can listen through `MountOptions.onCaughtPanic`.
