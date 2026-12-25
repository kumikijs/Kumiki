---
"@kumikijs/runtime": patch
---

The second bind of an effect's result is `()` where the emit passed nothing, instead of `undefined`, so `$k == ()` holds in the app as it does in a test.
