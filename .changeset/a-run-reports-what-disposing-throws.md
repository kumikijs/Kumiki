---
"@kumikijs/runtime": patch
---

`runScenario` and `smoke` report what disposing the app throws at the end of a run, and fail the run, instead of dropping it.

`runScenario` adds one more step after the scenario's, with `action` `"dispose"`, whose `errors` hold `dispose threw: <message>` and each error logged while disposing; `kumiki run` prints it as `[FAIL] step N: dispose`. `smoke` reports the same as issues of a new `dispose` phase (`SmokePhase` gains `"dispose"`), which `kumiki smoke` prints as `[dispose] …`. A host episode logger whose `onCommit` or `onEpisode` hook throws as disposing commits the episode of a request it cancelled is one source of such a throw. The steps and issues of the run itself are reported as before, and a run whose disposing reports nothing ends where it did.

When the mount throws once the app has started, and so disposes the app itself, `runScenario`'s step for the mount now holds what was logged during the mount, such as what that disposing reported, ahead of `mount threw: <message>`, as `smoke` already listed it. A run that throws before its report is built still disposes its mount, and what disposing logs or throws then reaches the console rather than being dropped.
