---
"@kumikijs/compiler": patch
---

`check` reports an `app.http` `on-401`, `on-403` or `on-5xx` that names a reducer whose own trigger types its payload as something other than the `HttpError` the status hands it.

The runtime calls that reducer with the `HttpError` as `$1`, and with nothing else, whatever its trigger is. A reducer on an effect's `.ok` read that `HttpError` as the effect's success value, so `session := $m.name` stored `undefined` at a 401 and `check` said nothing:

```
before: (no diagnostic)
after:  error E0201 type-mismatch at 23:23: Expected HttpError but got Me: on-401 calls reducer "signedOut" with the HttpError a 401 response fails with, but its trigger refresh.ok types $1 as Me — declare the reducer on=app.http-401
```

The same is reported for a storage, session or indexed effect's `.err` (`$1` is a `Text`), `app.error` (`$event` is a `PanicInfo`), `route.error` (`$event` is a `RouteErrorInfo`) and `route.enter` / `route.leave` (`$route` is a `Route`). `on=app.http-401`, an `http.*` effect's `.err` and a trigger that types no payload, such as `ui.click(...)`, are accepted as before. This refuses programs that used to pass, on purpose: each read a payload the status call does not hand it.
