---
"@kumikijs/runtime": patch
---

`policy=once` discards an emit exactly when its input is `==` to one already seen, so a record written with its fields in another order no longer runs twice, and inputs holding `Infinity` and `-Infinity`, or two picked files with the same name, size and type, are no longer taken for one.

The policy told inputs apart by their JSON text. That text keeps the order a record's fields were written in, writes every non-finite number as `null` and the browser `File` a picked file holds as `{}`, so it ran a second request for `{a: 1, b: 2}` after `{b: 2, a: 1}`, and dropped the emit of `{k: -Infinity}` after `{k: Infinity}`:

```
effect record in={a: Int, b: Int} out=Unit policy=once
emit record({a: 1, b: 2})
emit record({b: 2, a: 1})

before: two requests
after:  one request
```

It now asks `==` (docs/spec/language.md), the same question `List.contains` asks. An input that is `NaN`, or holds one in a field, an element, a payload or a `Map`'s value, is `==` to none, itself included, so each emit of one runs. A `NaN` in a `Map`'s key or a `Set`'s member compares as the key it is stored under, so a `Map` keyed by `0.0 / 0.0` emitted again is discarded.
