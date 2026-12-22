---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

The reducer `app.http` names for a status takes only the failure of an effect declared to fail with an `HttpError`, and an `http.get` / `http.post` / `http.put` / `http.patch` / `http.delete` effect declared to fail with anything else is now the compile error E0307.

That reducer is handed the `HttpError` a response failed with (docs/spec/http.md), but any failure whose value had a numeric `status` reached it. An effect declared `out=Result(Unit, Refusal)`, for `type Refusal = {status: Int, message: Text}`, that failed with a 401 ran the reducer `on-401` names as well, on a live mount, in the SSR pass, in a reducer-test or an `episode-test`, and in `kumiki replay`:

```
before: track fails with {status: 401, message: "locked"}  →  refused, then signedOut
after:  track fails with {status: 401, message: "locked"}  →  refused
```

An effect fails with an `HttpError` when its `out=`, through any alias, generic ones included, is a `Result` whose error type is assignable to `HttpError`. The compiler marks such an effect in the app it builds and the runtime routes by that mark, so routing follows the declared type, not the shape of the value a failure carries. `kumiki test --coverage` counts the status handlers for that effect's mocked failures alone.

Every HTTP request fails with an `HttpError`, so an HTTP request effect declared to fail with anything else would keep its failures from the status handlers. A program with one no longer compiles: `out=Result(Me, Text)`, `out=Result(Me, Refusal)` and an `out=` that is no `Result`, such as `out=Me` or `out=Unit`, on one of those five capabilities each report E0307 `err-type-not-http-error`. Declare `out=Result(T, HttpError)` instead. An effect on any other capability, and `http.cancel`, is not checked.

An episode log recorded before this change, in which another effect's failure ran the status handler, replays without that run, and a bootstrap that entered at the handler on such a failure replays from it as before. Either way `kumiki replay` names it in a `results no longer routed: <episode-id>: <effect> to <reducer>` summary, and an `episode-test` over that log fails on it.
