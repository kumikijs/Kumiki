---
"@kumikijs/compiler": patch
---

A test's mock outcome now takes exactly one payload, and `delay(...)` its milliseconds and one outcome: `ok()`, `err()` or an extra argument in `given.mocks` or an `episode-test`'s `mocks` is E0213.

`err()` handed the `.err` reducer `null` as its payload, which a `storage.*`, `session.*` or `indexed.*` effect delivers as the text `"null"`, and an extra argument was dropped without a word. A `Unit` half is written `ok(())`, as before.

```
before: (no diagnostic)
after:  error E0213 call-arity-mismatch: Mock "err" for "save" expects 1 argument(s) but got 0
```
