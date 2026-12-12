---
"@kumikijs/cli": patch
"@kumikijs/runtime": patch
---

A reducer-test with mocks, an `episode-test` and `kumiki replay` now fail an effect chain still running after 10000 reducers, naming the reducer they stopped before, instead of judging the slots it happened to stop at.

Each mocked result is delivered at once, so a chain whose `.ok` reducer emits its own effect again under `ok(…)` never ends. These runners stopped it after 10000 steps and then judged it as if it had ended, so a test asserting the value the chain was cut at passed and `kumiki replay` exited 0:

```
before: PASS  flow-stops-at-10000 (47ms)
after:  FAIL  flow-stops-at-10000
          expected: the effect chain ended
          actual:   effect chain still running after 10000 reducers — stopped, "saved" not run
          diff at:  (effect chain cut)
```

The limit counts reducers, the one that starts the chain included, in all three. An `episode-test` reports the cut ahead of every `expect`, as `expected: every effect chain ended` with each episode named and `diff at: episodes`. `kumiki replay` ends the episode's trace with `(effect chain still running after 10000 reducers — stopped, "saved" not run)`, prints `chains cut: <episode-id>: …` on stderr, exits 1, also when `--until-step` stops it after the cut, and goes on to the episodes after it. `ReplayReport` gains `chainsCut`, and the `episode-end` event `chainCut`.

`kumiki replay` now writes its whole trace before it exits 1. A long trace piped to another program used to lose its last lines, the final slots among them.
