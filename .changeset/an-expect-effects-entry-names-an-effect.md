---
"@kumikijs/compiler": patch
---

A reducer-test `expect.effects` entry that names no effect (`5`, `"persist"`, `count + 1`) is now E0713, and a capitalised effect (`Audit`, `Audit(1)`) is now expected by its name, where before both checked `ok` and the test failed whatever the reducer emitted.

An entry is read the same way by the checker, the wildcard placement and codegen: a lower-case or capitalised name, bare or called, is the effect it names, and a name that is no effect is E0104. `Audit()` parses as `Audit` does, so it is read bare. `null` stays E0235 and a whole-entry wildcard E0109, each alone, and codegen throws the E0713 message for a caller that skips check instead of lowering an effect called `?`.
