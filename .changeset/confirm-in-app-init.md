---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

`confirm` can be an `app.init` entry or an `expect.effects` argument: its `onYes` and `onNo` name reducers there as in an `emit`, where they were an undefined name (`E0103`).

The two names are also read as reducers in each branch when the argument is an `if`, a `match` or a `let … in`; a slot of the same name took their place there. `kumiki refs` and `kumiki rename` follow them in each place, and `kumiki fix` repairs a misspelled one from the program's reducers.
