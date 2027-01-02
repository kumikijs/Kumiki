---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

`check` warns (W0239) when a statement laid out after an `if`, a `for` or a `match` is taken by its body, and `kumiki fix app.kumiki W0239` writes the braces that end the body before it.

A body without braces takes every statement up to the next `|`, `else` or `}`, whatever the indentation, and nothing said so. An `else` laid out for an outer `if` and taken by an inner one is reported too.
