---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

`kumiki fix` rewrites the misspelt name itself, never the same word elsewhere on the line, because a diagnostic is now positioned at the name it quotes.

A slot misspelt in `usr.name := …` inside `reducer usr` no longer renames the reducer, and the reducer a test misspells is repaired when `reducer-test` stands on a line of its own. A misspelt reducer, motion, slot or selector tile is repaired from the names of its own layer, and a value from the names bound around it as well. A repair that shows the checker an error it could not read before is left out, and the others are written.
