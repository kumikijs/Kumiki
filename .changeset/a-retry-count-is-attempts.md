---
"@kumikijs/cli": patch
---

The spec now says that `N` in `retry=linear(N, …)` and `retry=exponential(N, …)` counts attempts, the first request included, and how long each later attempt waits.
