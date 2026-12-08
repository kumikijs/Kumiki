---
"@kumikijs/compiler": patch
---

A test's expected `route` that leaves out a field of `Route` is now E0214 at check, instead of passing check and failing on every run.

A `route` seed in `given.slots` still names only the fields it needs: the harness fills the rest from the empty route. An expected value in `expect.slots` or a `slots-equal` is compared as written, on every field, so a record naming only `path` could never equal the route a reducer leaves:

```
before: ok, then `kumiki test`: diff at slots.route {"path":"/posts/7"} -> {"path":"/posts/7","pattern":"/","params":{},"query":{},"hash":{"_tag":"None"}}
after:  error E0214 missing-record-field at 12:52: Record literal is missing field "pattern" of type Text — an expected "route" is matched on every field, unlike a seed
```

One E0214 is reported per field left out, at the record, as for any other record literal. In a `reducer-test`, `<any-id>` may stand for each field the test does not assert.
