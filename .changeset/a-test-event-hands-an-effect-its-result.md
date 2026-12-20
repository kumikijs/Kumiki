---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A reducer-test or property-test now hands a reducer on an effect's outcome the result written as `given.event`'s `value` / `error` and `key`, and `check` holds those fields to the trigger's binds.

A result reaches its reducer by position, `persist.ok($value, $key)` / `persist.err($error, $key)`,
and the test runner handed it only `$el` and `$event`, so `on=persist.err($e, _)` ran with `$e`
undefined whatever the test wrote. A test of `status := "failed: " + $e` expecting
`"failed: disk full"` failed with `"failed: "`, and one expecting `"failed: "` passed.

The test now writes each position as the field it is named by, `value` on `.ok` or `error` on
`.err`, and `key` for the input the effect was emitted with, as in
`given.event: {type: persist.err, error: "disk full", key: "draft"}`, and the reducer reads them
where the trigger binds them, in a reducer-test, in one with `given.mocks`, and in a
`property-test`'s `run-reducer`. `check` holds the result to the type its bind has (`Text` on a
storage `.err`), reports any other field, `el` included, as E0108, and reports a position the
trigger binds by a name but the test leaves out as E0214:

```
given.event is missing field "error", which reducer "failed" binds as $e on persist.err
```

An `app.error` or `route.error` reducer the same invariant runs ignores these fields, and beside a
reducer whose trigger types no `$event` any other field the test writes is that reducer's to read.
