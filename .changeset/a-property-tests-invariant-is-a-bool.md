---
"@kumikijs/compiler": minor
---

The `invariant` of a `property-test` must be a `Bool`; another type is E0201.

An invariant such as `run-reducer(inc).slots.count` passed on every value but 0, `""` and the like, because the test only looked at whether it was truthy.
