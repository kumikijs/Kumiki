---
"@kumikijs/compiler": patch
---

A wildcard in a reducer-test's `expect` that an expression computes with (`<slots.step> + 5`, `<slots.count>.show`), or that stands for the expected panic or a whole expected effect, is now E0109, where before the test checked `ok` and could never pass.

The check walks `expect` from each section: a wildcard may stand as a slot's value or an `expect.effects` argument, and inside either as a List or Tuple item, a record field, a map key or value, a Set member or a variant payload. A wildcard reported E0109 has no type, so it no longer also draws an E0201 from being typed as its slot.
