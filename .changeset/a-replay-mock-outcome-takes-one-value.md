---
"@kumikijs/cli": patch
---

`kumiki replay --mock '<effect>: ok()'` and `'<effect>: err()'` are now refused with `invalid --mock` and exit code 2, since an outcome carries exactly one JSON value; write `ok(null)` or `err(null)` for `null`.

The empty form was read as `null`, so `err()` on a `storage.*`, `session.*` or `indexed.*` effect handed its `.err` reducer the text `"null"`, though a test's mock refuses the same `err()` with E0213.

```
before: [effect-end] persist err = "null" (mock:fixed)
after:  invalid --mock 'persist: err()': an outcome takes exactly one JSON value; write err(null) for null
```
