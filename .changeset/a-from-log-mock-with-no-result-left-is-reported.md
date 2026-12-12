---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

A `from-log` mock that finds no recorded result left is now reported, by `kumiki replay` and by a failing `episode-test`, instead of replaying as if the effect had been ignored.

Such an emit gets no result, as under `ignore`, so the `.ok` / `.err` reducers the recorded run went on to run do not run in the replay. `kumiki replay` printed it as `(ignored)` and said nothing more, and an `episode-test` passed over it. Now the trace line reads `[effect-end] save (no recorded result left)`, the run ends with `from-log results missing: ep_0001: save`, and an `episode-test` fails ahead of every `expect`:

```
FAIL  from-log-with-nothing-recorded (1ms)
  expected: a recorded result for every emit a from-log mock answers
  actual:   ep_0001: no recorded result left for save
  diff at:  mocks
```

An emit the recorded run released before it had a result, or its policy dropped, is not reported: a `from-log` mock now answers it with the `effect-cancel` the run recorded, as for a `debounce` emit a newer one replaced or a launch disposing the app cancelled, printed `[effect-cancel] <effect>` where it printed `(ignored)`, and answers an emit `throttle` or `once` dropped with nothing, as the run recorded nothing for it.

A `from-log` mock now answers each emit with the result the run recorded for an emit of the same input, the `args` of its `effect-start`, where it handed out the effect's results in the order the log lists them. Under `once`, an emit of an input the run had had, made ahead of a new input's emit in the same episode, took the new input's result, so an `.ok` reducer that reads its input (`$2`) replayed a different value than the run wrote and `slots-equal: from-log` failed on a run that was right. An emit whose input no recorded `effect-start` carries is now reported as missing, unless the run's policy dropped it.

`ReplayReport` gains `fromLogResultsMissing`, and an `effect-end` replay event's `source` can be `missing`.
