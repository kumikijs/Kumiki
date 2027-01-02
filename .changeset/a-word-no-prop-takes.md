---
"@kumikijs/compiler": minor
---

`kumiki check` warns of a word that a prop has no meaning for, such as `align: "centre"`, `side="top"` or `placement="middle"` (W0234).

These props take a `Text`, and `wrap` a `Bool`: a value of another type is now E0201.
