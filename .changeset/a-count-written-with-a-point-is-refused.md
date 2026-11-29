---
"@kumikijs/compiler": patch
---

A `retry=` count, a property-test `count`, a motion's `duration` and `iteration`, and the length `len-eq` / `len-lt` / `len-gt` take are refused when written with a point, such as `count = 1.0`, as `0.5` already was, and so is a duration such as `1.5s` or `300.0ms`, which is a whole number of its unit

Each of these took the number JavaScript read the literal as, so `1.0`, and
`0.99999999999999999`, which is read as `1`, passed:

```kumiki
effect loadQuote cap=http.get in=Unit out=Result(Text, HttpError)
                 retry=linear(1.0, 500ms)
                 map-request={url: "/quote", decode: Decoder.Json(Text)}
```

A literal with a point is a `float`, so each place now gives the error `0.5`
gets there:

```
$ kumiki check quote.kumiki
Error: Parse error at 2:31: Retry count must be a whole number, 0 or more (got 1.0)
```

The retry count and the property-test count are parse errors at the literal,
and their messages show it as written. `duration: 300.0` and `iteration: 2.0`
are E0402 at the `motion`. `len-lt(7.0)` is E0804, which shows the argument as
written (`argument 1 is 7.0`). The same counts written with no point, `1`,
`300` and `7`, are taken as before.

A duration was checked only for its sign, so `timer(0.5s)` and
`retry=linear(2, 1.5s)` passed and waited 500ms and 1500ms. In a `retry=`
delay, a `debounce` or `throttle` window and a `timer` interval, a duration
written with a point is now a parse error at its number, shown as written:
`Duration must be a whole number, 0 or more (got 1.5)`. Write it in a smaller
unit instead, `500ms` or `1500ms`.
