---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

The bootstrap episode in the snapshot of `renderToString` no longer holds what each `app.init` effect was given and answered, what a reducer read from its environment, or a panic's stack and cause.

A page showed one field of a response and shipped all of it, a value kept in a `volatile` slot included. It now holds the last write of each slot alone. The `onEpisode` option hands the server the whole episode for its log. `kumiki replay` and `episode-test` make the writes of a served copy as recorded, and report what failed on the server.
