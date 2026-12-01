---
"@kumikijs/runtime": patch
---

`runScenario` and `smoke` report what disposing the app throws at the end of a run, and fail the run, instead of dropping it.

`runScenario` adds one more step after the scenario's, with `action` `"dispose"`, whose `errors` hold `dispose threw: <message>` and each error logged while disposing; `kumiki run` prints it as `[FAIL] step N: dispose`. `smoke` reports the same as issues of a new `dispose` phase (`SmokePhase` gains `"dispose"`), which `kumiki smoke` prints as `[dispose] …`. A host episode logger whose `onCommit` or `onEpisode` hook throws as disposing commits the episode of a request it cancelled is one source of such a throw. The steps and issues of the run itself are reported as before, and a run whose disposing reports nothing ends where it did.
