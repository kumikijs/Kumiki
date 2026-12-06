---
"@kumikijs/runtime": patch
---

Hydration skips a snapshot entry named `toString`, `constructor` or `__proto__` unless the app declares a slot by that name, instead of adding it to the app's slots or replacing their prototype.

The slot overlay took every entry of `snapshot.slots` whose name passed `name in app.slots`, and `in` also answers for the names `app.slots` inherits from `Object.prototype`. A snapshot `{"count": 3, "toString": 5, "__proto__": {"injected": 1}}` gave the client a `toString` slot, and the `__proto__` entry became the prototype of its slot table:

```
before: own slots count, toString, route; app.live.injected = 1
after:  own slots count, route;           app.live.injected = undefined
```

The overlay now takes an entry only when the app declares a slot of its own by that name, and writes it as an own entry of the slot table, so a slot the app declares as `__proto__` takes its entry like any other. An entry for a name this version of the app does not declare, such as one a server running another version sent, is skipped as before.
