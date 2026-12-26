---
"@kumikijs/runtime": patch
---

A `property-test` counterexample is shrunk through every part of its value, so a recursive value is reported as small as it can fail.

A union value, a `Result`, a list's elements, a map's values and the payload of a `Some` were reported as generated. Each shrinks by its own type now, and a value of a recursive type first moves to a value of that type inside it.
