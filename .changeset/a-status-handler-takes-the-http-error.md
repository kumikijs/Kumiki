---
"@kumikijs/compiler": patch
---

`check` reports an `app.http` `on-401`, `on-403` or `on-5xx` that names a reducer which reads a value the status call does not hand it.

The runtime calls that reducer with the `HttpError` as `$1` and the request's key as `$2`, and with nothing else, whatever its trigger is. A reducer on an effect's `.ok` read that `HttpError` as the effect's success value, so `session := $m.name` stored `undefined` at a 401 and `check` said nothing:

```
before: (no diagnostic)
after:  error E0201 type-mismatch at 21:23: Expected HttpError but got Me: on-401 calls reducer "signedOut" with the HttpError a 401 response fails with, but its trigger refresh.ok types $m as Me — name a reducer that does not read $m, such as one on=app.http-401
```

The same is reported for a storage, session or indexed effect's `.err` that binds `$1` (a `Text`), and for a body that reads `$event`, `$el` or `$route`, none of which the call fills: `on=ui.input(Draft)` with `draft := $event.value` stored `undefined` the same way. A reducer that reads none of these takes the call whatever its trigger, so `on=logout.ok()` and `on=refresh.ok(_, _)` pass as before, and a reducer on any `app.http-*` trigger may be named for any status. A program that read such a value used to pass, and is now refused.
