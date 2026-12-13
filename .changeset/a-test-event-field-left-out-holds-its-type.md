---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A field a test's `given.event` leaves out for an `app.error` or `route.error(<pattern>)` reducer now holds a value of its type rather than `undefined`.

A reducer-test or a `run-reducer` step handed the reducer exactly the fields the test wrote, so `given.event: {}`, or no `given.event` at all, ran it on a `PanicInfo` whose fields read as `undefined`, and a reducer that writes `$event.message` into a `Text` slot left `undefined` there:

```
before: FAIL  omitted  diff at: slots.last  "init" -> undefined
after:  the reducer reads message as "" and writes it
```

Each field the test leaves out now holds a blank value of its type, as a `route` seed's left-out fields hold the empty route's: `message` and `location` are `""`, `episode-id` and `cause` are `None`, `category` is `"unknown"`, and a `route.error(<pattern>)` reducer's `pattern` is the one it names. Where an invariant runs reducers of both kinds, each reads the left-out fields as its own type's, and the `app.error` reducer no longer reads a `pattern` the test writes. Only `$event` is filled in, as a live panic hands the reducer no `$el`: `$el` still holds the fields the test writes. A field neither type declares, which an `el` value the checker cannot type can carry, now fails the test instead of reaching the reducer. Every other trigger's `$event` still holds only the fields the test writes.
