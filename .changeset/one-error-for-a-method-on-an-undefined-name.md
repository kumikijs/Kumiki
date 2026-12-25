---
"@kumikijs/compiler": patch
---

A method the runtime lacks, called on an undefined name (`math.xyz(1)`), is reported once, as the undefined name (`E0103`), and no longer as an unimplemented method (`E0801`) too.
