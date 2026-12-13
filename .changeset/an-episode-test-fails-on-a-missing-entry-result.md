---
"@kumikijs/runtime": patch
---

An `episode-test` now fails when its log lacks the result an `.ok` / `.err` entry reducer ran on, naming the episode and the reducer in the words of `kumiki replay`'s trace.

A trimmed or hand-edited log can keep an `ssr.hydrate` bootstrap's reducer step and lose the effect result before it. Replay then runs the reducer with no `$1`, so `no-panics` / `no-errors` passed over a reducer that ran on nothing, or failed on a panic it raised only for want of `$1`, and `slots-equal` named the slot it got wrong rather than the missing result. The test now fails after the episodes that were not replayed and ahead of every `expect`:

```
FAIL  bootstrap-without-its-result (1ms)
  expected: a recorded result for every entry reducer
  actual:   ep_0001: no recorded result for loaded
  diff at:  episodes
```
