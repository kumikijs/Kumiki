---
"@kumikijs/compiler": patch
---

A bare `.get` on a `Map` or a `List` is now E0213, the same as `.get()` there, instead of passing `check` and putting the whole map or list in an `Option` slot.

`.get` may be written without parentheses because the `Option` / `Result` reading takes no argument. On a `Map` it takes a key and on a `List` an index, and the bare form was never counted there, so `v := m.get` passed `check` and, at run time, stored the map itself in `v`:

```
before: (no diagnostic)
after:  error E0213 call-arity-mismatch at 6:35: Method ".get" on "Map" expects 1 argument (key) but got 0 — ".get" with no arguments is the "Option" / "Result" reading
```

The message is the one `.get()` gives on that receiver, through an alias, a record field, a generic field, a `let` or a `fn` parameter alike. A bare `.get` on an `Option`, a `Result`, or a program union that reads as one is unchanged, a record field named `get` is still that field, and a receiver whose type is not decided raises nothing.

In an `error(field=…)` path, a bare `.get` on a `Map` or a `List` is now this E0213 rather than E0230, as a member named without the arguments it takes already was there (`form.email.contains`). A `bind=` target through it stays E0602.
