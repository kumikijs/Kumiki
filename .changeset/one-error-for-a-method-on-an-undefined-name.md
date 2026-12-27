---
"@kumikijs/compiler": minor
"@kumikijs/cli": patch
---

A method the runtime lacks, called on an undefined name (`math.xyz(1)`), is reported once, as the undefined name (`E0103`), and no longer as an unimplemented method (`E0801`) too.

`kumiki check --types` and `--effects`, which leave the undefined name out, still report the method. `check` takes a new option, `followOns`, that keeps such a diagnostic with the code it follows in `followsFrom`.
