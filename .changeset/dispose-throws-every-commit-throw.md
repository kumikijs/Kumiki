---
"@kumikijs/runtime": patch
---

Disposing an app whose episode logger throws as its in-flight requests are cancelled now throws what each of those commits threw, not only the first, and a `mount` that throws after starting reports each to the console

Disposing the app cancels each request it still holds, which commits that request's episode, and a
host episode logger's `onCommit` or `onEpisode` hook can throw on each commit. `dispose` ran them
all but threw only the first, so the rest left no trace, and a `mount` that threw once the app had
started reported only the first to the console. Now `dispose` throws what each commit threw, the
one throw or one `AggregateError` holding each in the order they were thrown, as it does for its
other steps, and a failed `mount` reports each to the console.
