---
"@kumikijs/cli": patch
---

The spec says what `N` in `retry=linear(N, …)` and `retry=exponential(N, …)` counts: every attempt, the first request included, with the waits before each later one.
