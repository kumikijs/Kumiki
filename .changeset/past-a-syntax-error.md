---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/vite": minor
---

A syntax error no longer hides the rest of the program: one run reports every definition that does not parse together with the errors of the others, and `list`, `view`, `refs`, `replace`, `edit`, `remove` and `fix` work on such a program.

What may only be wrong because a definition does not parse, such as a reference to its name, is held back until it does. `compile()` returns syntax errors with the other diagnostics instead of throwing. `parseSource(source)` reads a program around its syntax errors, and `lex` and `parse` still throw at the first one.

`kumiki add` is also refused when the text it adds would change a definition before it, as when it closes a string that one leaves open.
