---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

`kumiki fix` without `--apply` lists as a `fix` only what `--apply` writes, and marks a repair that would add an error as `refused`, with that error.

The dry run now tries the repairs as `--apply` does. Each line names the definition that is changed, and `--apply` prints the repairs it wrote. A repair of a definition another agent locked is `refused` too. The tools `kumiki_fix` and `kumiki_auto_patch` answer the same.
