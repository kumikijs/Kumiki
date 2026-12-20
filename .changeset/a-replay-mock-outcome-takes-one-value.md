---
"@kumikijs/cli": patch
---

`kumiki replay --mock '<effect>: ok()'` and `'<effect>: err()'` are now refused with `invalid --mock` and exit code 2, since an outcome carries exactly one JSON value, as a test's mock outcome does.

The empty form was read as `null`, so `err()` on a `storage.*`, `session.*` or `indexed.*` effect handed its `.err` reducer the text `"null"`, though a test's mock refuses the same `err()` with E0213. Write the value the reducer should see instead: such an effect fails with `Text`, so `err("quota")` delivers `"quota"`, while `err(null)` still delivers the text `"null"`, the JSON text of `null`.

```
before: [effect-end] persist err = "null" (mock:fixed)
after:  invalid --mock 'persist: err()': an outcome takes exactly one JSON value; write err(null) for null
```
