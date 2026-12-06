---
"@kumikijs/runtime": patch
---

`==` on a record, tuple, `List`, `Map` value or variant that holds `NaN` is now `false` when both sides are the same value, as it already was for two such values built apart and for the bare `NaN`.

`==` compared the two sides by reference before it compared what they held, so a slot holding `NaN` anywhere was `==` to itself, and `List.contains` and `List.unique` agreed:

```
slot s : {k: Float} = {k: 0.0}
reducer arm on=ui.click(Arm) do= s := {k: 0.0 / 0.0}

s == s           before: true   after: false
s.k == s.k       false (unchanged)
[s].contains(s)  before: true   after: false
```

A `kumiki replay` step still reports a slot a write left holding the very value it held as unchanged.
