---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
"@kumikijs/compiler": patch
---

`kumiki add`, `edit`, `patch apply` and `patch revert` refuse a definition that would change what a name elsewhere in the file reads, such as a `fn random` in a file whose reducer calls the built-in `random()`.
