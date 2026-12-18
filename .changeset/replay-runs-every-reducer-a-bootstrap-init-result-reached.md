---
"@kumikijs/runtime": patch
---

Replay now runs every reducer an `ssr.hydrate` bootstrap's `app.init` results reached, handing each the emit's input as `$2`, as the server pass did.

It used to run only the bootstrap's first reducer, on `$1` alone. A second reducer on the same result, the reducers of a second `app.init` effect, and the reducer `app.http` names for a failed result's status after that result's own `.err` reducers never ran, so an `episode-test` with `slots-equal: from-log` over such a bootstrap failed on a slot mismatch.
