---
"@kumikijs/runtime": patch
---

An `episode-test` whose log holds no episodes now fails, instead of passing every expectation over a replay of nothing.

An empty log — an empty file, one of blank lines, or `[]` — replays nothing: every slot stays at its initial value, which is what `slots-equal: from-log` expects of a log that wrote none, and no panic or error is raised. So a fixture that a failed re-record emptied kept its test green while it tested nothing. The test now fails ahead of every `expect`:

```
FAIL  replay-empty-log (1ms)
  expected: at least one episode in the log
  actual:   the log holds no episodes, so nothing was replayed
  diff at:  load
```
