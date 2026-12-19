---
"@kumikijs/compiler": patch
---

`kumiki test --coverage` counts the reducer `app.http` names for a status as covered, with the effects it emits, when a test's mocked failure reaches it.

A failed result whose status `app.http` routes (`on-401`, `on-403`, `on-5xx`) runs the reducer it names, in a reducer-test as in an `episode-test`, but coverage counted only the effect's own `.err` reducers, so that reducer and what it emits were listed as uncovered:

```
before:  reducers  2/3  (uncovered: signedOut)
         effects   1/2  (uncovered: forgetToken)
after:   reducers  3/3
         effects   2/2
```

An `err` mock whose record literal spells its `status` counts the reducer named for that status. Any other `err` mock, and a `from-log` mock, count every reducer `app.http` names when the effect fails with an `HttpError`, an alias of it included, and none otherwise.
