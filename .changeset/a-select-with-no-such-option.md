---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

A `select` without a `placeholder` whose value none of its options has is blank, and any option can be picked, the first one too.

It showed the first option while the slot held something else, and picking that option did nothing. `check` warns (W0240) when the slot of such a `select` starts with the value of no option. `required` holds the form back while the `select` is blank.
