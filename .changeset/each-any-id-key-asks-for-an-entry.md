---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

Several `<any-id>` keys in one Map literal of a test each ask for an entry of their own.

Two of them used to collapse into the last, so `{<any-id>: "zzz", <any-id>: "a"}` passed for a reducer that added one entry, and a test naming both of two added entries failed.

The `expected:` line of a failing test also shows a wildcard as it is written, `"<any-id>"`, instead of the marker it compiles to.
