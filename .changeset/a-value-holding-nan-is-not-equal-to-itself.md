---
"@kumikijs/runtime": patch
---

`==` on a record, tuple, `List`, `Map` value or variant that holds `NaN` is now `false` when both sides are the same value, as it already was for two such values built apart and for the bare `NaN`.

`==` compared the two sides by reference before it compared what they held, so a slot holding a record, tuple, `List`, `Map` value or variant with `NaN` in it was `==` to itself, and `List.contains` and `List.unique` agreed:

```
slot s : {k: Float} = {k: 0.0}
reducer arm on=ui.click(Arm) do= s := {k: 0.0 / 0.0}

s == s           before: true   after: false
s.k == s.k       false (unchanged)
[s].contains(s)  before: true   after: false
```

A `NaN` in a `Map`'s key or a `Set`'s member is stored as the key's text, so a `Map` keyed by `0.0 / 0.0` is still `==` to itself.

A test and `kumiki replay` ask whether a value is the same one, not `==`: they compare as `==` does, except that `NaN` is the same as `NaN`. `<slots.s>` over a slot holding `{k: 0.0 / 0.0}`, `slots-equal` and a `tile-test`'s fields go on matching it, and an expected value holding `NaN` now matches too:

```
expect = {slots: {t: {k: 0.0 / 0.0}}}   # t holds {k: NaN}
before: fails, {"k":NaN} -> {"k":NaN}
after:  passes
```

`kumiki replay` reports no change for a write that leaves a slot holding the same value with `NaN` in it, such as `f := f` on a `Float` slot holding `NaN`, or a record holding `NaN` built anew from what the slot held. It reported such a write as a change, with a `signal-update` step that `--until-step` counts.
