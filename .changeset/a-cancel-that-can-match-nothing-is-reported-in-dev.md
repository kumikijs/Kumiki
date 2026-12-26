---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

`kumiki dev`, `kumiki run` and `kumiki smoke` report an `http.cancel` whose id no request of the app can have had.

The id names an effect the app does not have, has a form the effect's policy does not yield, or has a `latest-per-key` key no emit ran under while requests under other keys are in flight. A slot can hold such an id across a hot reload that renamed the effect or changed its policy, or when a host wrote it. A cancel that came too late is not reported.

`onDiagnostic` is handed it as `{kind: "unmatchable-cancel", ...}`, which carries no `tileKind` and no `id`: a sink that reads those has to look at `kind` first. The summary line of `kumiki smoke` is headed `runtime diagnostics:` instead of `reconcile diagnostics:`.
