---
"@kumikijs/compiler": patch
---

A reducer-test's `expect` with both `panic` and `slots` or `effects` is E0717, where the state used to be dropped and the test passed on the panic alone.
