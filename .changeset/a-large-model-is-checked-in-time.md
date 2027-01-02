---
"@kumikijs/compiler": patch
---

`kumiki check` compares two linked types in time that grows with the types and not with the paths between them, so a program of 26 records with three links each takes 0.3 s and not 11.
