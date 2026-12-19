---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

`kumiki refs` and `kumiki rename` now find an `expect.effects` entry that names a capitalised effect, so renaming `effect.Audit` rewrites `Audit` and `Audit(5)` in a reducer-test, as renaming `effect.persist` rewrites `persist`.

A capitalised name parses as a variant, bare or called, and the reference walker read only a lowercase entry (a name or a call). `kumiki refs <file> effect.Audit` left out every test that expects `Audit`, `kumiki rename <file> effect.Audit Ledger` left `Audit` in those tests, and renaming a lowercase effect to a capitalised name (`effect.persist` to `Store`) was refused, because the rewritten `Store(…)` entry was no longer read as the effect. The walker now reads each entry the way the checker does, so `refs` lists those tests and `rename` rewrites them, the MCP `kumiki_refs` and `kumiki_rename` tools included, and renaming `effect.persist` to `Store` goes through when no `app.init` calls it. A called entry's arguments are read as any call's are, whatever the case of its name.
