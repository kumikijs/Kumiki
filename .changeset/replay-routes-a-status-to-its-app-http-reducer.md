---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

Replay now hands a failed result to the reducer `app.http` names for its status, as the live runtime does, so an `ssr.hydrate` bootstrap that reducer opens replays as recorded.

A reducer named by `on-401` / `on-403` / `on-5xx` and declared on another effect's `.ok` / `.err` used to read as missing its entry result: `kumiki replay` printed `(no recorded result for <reducer>)` and ran it with no `$1`, so an `episode-test` over the bootstrap failed on a panic the program never raised. Replay now hands it the failed result it ran on, whatever event it is declared on. A mocked `err` carrying such a status also reaches that reducer now, instead of counting as an unhandled error.
