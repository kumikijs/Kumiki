---
"@kumikijs/runtime": minor
---

`kumiki replay` and `episode-test` run the program's `app.error` reducers after a replayed panic or a refused emit, as the run did, so `slots-equal: from-log` passes on a program that keeps its failures in a slot.

Replay re-threw a recorded panic but told no `app.error` reducer about it, so the slots those reducers wrote kept their old values:

```
before: FAIL  replay-catches
          diff at:  slots.failures  1 -> 0
after:  PASS  replay-catches
```

Each `app.error` reducer runs where the run ran it, with the `PanicInfo` the run handed it, and its writes and emits replay as any reducer's do. A failure of an `app.error` reducer's own inside the episode is not told to `app.error` again, a refusal under `debounce` or `queue`, which the run told `app.error` about in an episode of its own, is left to that episode, and an `ssr.hydrate` bootstrap, whose server pass told no one, tells no one. Replay refuses each emit as if it were the effect's only one, so under `once` and `throttle` it also tells `app.error` about the refusal of an emit the run discarded.
