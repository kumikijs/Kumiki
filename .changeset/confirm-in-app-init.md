---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

`confirm` can be an `app.init` entry or an `expect.effects` argument: its `onYes` and `onNo` name reducers there as in an `emit`, where they were an undefined name (`E0103`).

`kumiki refs` and `kumiki rename` follow the two names in each place.
