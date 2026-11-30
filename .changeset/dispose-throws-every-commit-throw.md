---
"@kumikijs/runtime": patch
---

Disposing an app with several requests in flight now throws what each of their episodes' commits threw, not only the first, and a `mount` that throws reports each one

Disposing the app cancels each request it still holds, which commits that request's episode, and a
host episode logger's `onCommit` or `onEpisode` hook can throw on each commit. `dispose` ran them
all but threw only the first, so the rest left no trace, and a `mount` that threw once the app had
started reported only the first to the console. Now `dispose` throws them all, the one throw or one
`AggregateError` holding each in the order they were thrown, as it does for its other steps, and a
failed `mount` reports each.
