---
"@kumikijs/runtime": patch
"@kumikijs/compiler": patch
---

The reducer `app.http` names for a status takes only the failure of an effect declared to fail with an `HttpError`, so another effect's failure that carries a `status` reaches its own `.err` reducers alone.

That reducer is handed the `HttpError` a response failed with (docs/spec/http.md), but any failure whose value had a numeric `status` reached it. An effect declared `out=Result(Unit, Refusal)`, for `type Refusal = {status: Int, message: Text}`, that failed with a 401 ran the reducer `on-401` names as well, on a live mount, in the SSR pass, in a reducer-test or an `episode-test`, and in `kumiki replay`:

```
before: track fails with {status: 401, message: "locked"}  →  refused, then signedOut
after:  track fails with {status: 401, message: "locked"}  →  refused
```

An effect fails with an `HttpError` when its `out=`, through any alias, generic ones included, is a `Result` whose error type is assignable to `HttpError`. The compiler marks such an effect in the app it builds and the runtime routes by that mark, so no program needs a change. `kumiki test --coverage` counts the status handlers for that effect's mocked failures alone.

An episode log recorded before this change, in which another effect's failure ran the status handler, replays without that run, and a bootstrap that entered at the handler on such a failure reports its result missing.
