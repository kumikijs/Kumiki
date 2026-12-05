---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

A `from-log` mock that finds no recorded result left is now reported, by `kumiki replay` and by a failing `episode-test`, instead of replaying as if the effect had been ignored.

Such an emit gets no result, as under `ignore`, so the `.ok` / `.err` reducers the recorded run went on to do not run. `kumiki replay` printed it as `(ignored)` and said nothing more, and an `episode-test` passed over it. Now the trace line reads `[effect-end] save (no recorded result left)`, the run ends with `from-log results missing: ep_0001: save`, and an `episode-test` fails ahead of every `expect`:

```
FAIL  from-log-with-nothing-recorded (1ms)
  expected: a recorded result for every emit a from-log mock answers
  actual:   ep_0001: no recorded result left for save
  diff at:  mocks
```

`ReplayReport` gains `fromLogResultsMissing`, and an `effect-end` replay event's `source` can be `missing`.
