---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A reducer-test of a reducer an effect's outcome triggers now hands it the result it binds, written as `given.event: {type: persist.err, error: "disk full", key: "draft"}`, and `kumiki check` holds those fields to the trigger's binds

A result reaches its reducer by position, `persist.ok($value, $key)` / `persist.err($error, $key)`,
and the test runner handed it only `$el` and `$event`, so `on=persist.err($e, _)` ran with `$e`
undefined whatever the test wrote. A test of `status := "failed: " + $e` expecting
`"failed: disk full"` failed with `"failed: "`, and one expecting `"failed: "` passed.

The test now writes each position as the field it is named by, `value` on `.ok` or `error` on
`.err`, and `key`, and the reducer reads them where the trigger binds them, in a reducer-test, in
one with `given.mocks`, and in a `property-test`'s `run-reducer`. `check` holds the result to the
type its bind has (`Text` on a storage `.err`), reports any other field, `el` included, as E0108,
and reports a position the trigger binds by a name but the test leaves out as E0214:

```
given.event is missing field "error", which reducer "failed" binds as $e on persist.err
```
