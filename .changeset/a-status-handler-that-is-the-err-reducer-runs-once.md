---
"@kumikijs/runtime": patch
---

A reducer that is both the failing effect's own `.err` reducer and the one `app.http` names for the status now runs once per failure, not twice.

With `http = {on-5xx: refreshFailed}` and `reducer refreshFailed on=refresh.err($e, _) do= n := n + 1`, one 503 from `refresh` ran `refreshFailed` as the `.err` reducer and then again as the status handler, so `n` went up by 2:

```
before: [FAIL] step 0 (one 503 from refresh)
            assert: state n: expected 1, got 2
after:  [ok] step 0 (one 503 from refresh)
```

The mount, the server pass, replay and a reducer-test now take the reducers a result reaches from one list: the effect's own reducers for the outcome, then, for a failure, the reducer `app.http` names for its status when it is not already one of them. A status handler on any other trigger, including another effect's `.err`, still runs after the effect's own `.err` reducers.

A log recorded before this change holds two `reducer` steps for such a failure; `kumiki replay` now runs the reducer once for it.
