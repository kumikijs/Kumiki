---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

A comma may follow the last item of every comma-separated list, and the first variant of a union may have a `|` in front of it.

`[1, 2,]`, `column(text("a"),)` and a `type U =` with one `| Variant` per line used to be parse errors whose messages named neither. Two commas in a row stay an error, and the message names the comma.
