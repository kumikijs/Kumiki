---
"@kumikijs/compiler": patch
---

A wildcard in a reducer-test's `expect` that is part of an expression (`<slots.step> + 5`, `<slots.count>.show`, `if c then <slots.n> else 0`), or that stands for the expected panic or a whole expected effect, is now E0109, so a test that passed `check` before can fail it now: write the expected value out instead (`count: 8`).

A wildcard reported E0109 has no type, so it no longer also draws an E0201 from being typed as its slot.
