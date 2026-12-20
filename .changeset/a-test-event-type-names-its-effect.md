---
"@kumikijs/compiler": patch
---

A test's `given.event` written as an effect's outcome, such as `type: persist.err`, now names the effect `persist`: `kumiki refs` lists the test, `kumiki rename` rewrites it, and `kumiki check` reports an effect that does not exist there

The trigger `on=persist.err(…)` already named the effect; the test that stands in for that
trigger did not. A rename of `persist` left the test writing `persist.err`, and a misspelt
`type: presist.err` checked `ok`. Both are now held to the trigger's vocabulary, a declared or
standard effect and `ok` / `err`:

```
type: presist.err
  before: ok
  after:  error E0104 undef-effect at 48:60: Reference to undefined effect "presist"
type: persist.done
  before: ok
  after:  error E0108 undef-member at 43:60: Effect "persist" has no outcome "done": its result is persist.ok or persist.err
```

A standard effect's outcome (`toast.ok`) is accepted, and a `ui.*`, timer or `route.*` event
names no effect, as before.
