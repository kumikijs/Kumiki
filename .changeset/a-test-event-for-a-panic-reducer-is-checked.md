---
"@kumikijs/compiler": patch
---

A test's `given.event` for an `app.error` or `route.error(<pattern>)` reducer is checked against the `PanicInfo` / `RouteErrorInfo` that reducer reads as `$event`.

A reducer-test builds the reducer's `$event` from the `given.event` fields other than `type` and `target`, or from its `el` value. Nothing checked them, so a test could hand an `app.error` reducer a payload no panic carries: `{message: 5}` passed `check`, and the reducer wrote an `Int` into a `Text` slot.

```
before: ok
after:  error E0201 type-mismatch at 10:55: Expected Text but got Int
```

The record names only the fields the test needs. Each holds a value of its field's type (E0201), and a name the type does not have is E0108, as reading it in the reducer is:

```
error E0108 undef-member at 10:46: Reducer "onPanic" reads $event as a PanicInfo, which has no field "mesage" ("message" / "location" / "episode-id" / "cause" / "category"): a test's given.event names as many of them as the test needs
```

The same holds for a reducer a property-test's invariant runs with `run-reducer`; when it runs both kinds, a field is E0108 only if neither type has it, and an `el` value that is not a record is held to `RouteErrorInfo`. With `el`, the fields beside it are left out of `$event` and not checked. A field the test leaves out is still absent from `$event`. On every other trigger `$event` has no declared type, and its payload is not checked.
