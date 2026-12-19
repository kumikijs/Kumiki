---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

Replay now hands a failed result to the reducer `app.http` names for its status, as the live runtime does, so an `ssr.hydrate` bootstrap that reducer opens replays as recorded.

A reducer named by `on-401` / `on-403` / `on-5xx` and declared on another effect's `.ok` / `.err` used to read as missing its entry result: `kumiki replay` printed `(no recorded result for <reducer>)` and ran it with no `$1`, so an `episode-test` over the bootstrap failed on a panic the program never raised. Replay now hands it the failed result it ran on, whatever event it is declared on. A mocked `err` carrying such a status now reaches that reducer too, after the effect's own `.err` reducers. Replay used to skip it, and counted the `err` as an unhandled error when the effect had no `.err` reducer of its own.
