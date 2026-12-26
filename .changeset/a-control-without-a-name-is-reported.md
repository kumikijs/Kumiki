---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
---

`--strict-a11y` now reports a control that no label and no `aria-label` names (E0706).

It covers `input`, `textarea`, `select`, `slider`, `check`, `radio` and `switch`. A `placeholder` does not name a control, and a `label {for: …}` does not name a `check`, a `radio` or a `switch`, which carry their `id` on the `<label>` element that wraps the box: give a `check` or a `radio` its own `label`, and a `switch` an `aria-label`. A name that is computed, or that a tile's call site may write, is not reported.
