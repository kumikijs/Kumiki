---
"@kumikijs/runtime": patch
---

Hydration takes a snapshot entry only for a slot the app declares and does not mark `volatile`, so an entry named `toString`, `constructor` or `__proto__` no longer becomes a slot or the slots' prototype, and a `volatile` slot keeps its declared default even when a server running a version that does not declare it `volatile` sent an entry for it.

The slot overlay took every entry of `snapshot.slots` whose name passed `name in app.slots`, and `in` also answers for the names `app.slots` inherits from `Object.prototype`. A snapshot `{"count": 3, "toString": 5, "__proto__": {"injected": 1}}` gave the client a `toString` slot, and the `__proto__` entry became the prototype of its slot table:

```
before: own slots count, toString, route; app.live.injected = 1
after:  own slots count, route;           app.live.injected = undefined
```

The overlay also wrote an entry for a slot the client declares `volatile`, which a server whose version declares the slot without `volatile` puts in the snapshot: the page showed the served value rather than the declared default, and a `volatile` slot whose initial value threw on the client started from that entry instead of keeping the app from starting.

The overlay now takes an entry only when the app declares a slot of its own by that name that is not `volatile`, and writes it as an own entry of the slot table, so a slot the app declares as `__proto__` takes its entry like any other. An entry for a name this version of the app does not declare, such as one a server running another version sent, is skipped as before.
