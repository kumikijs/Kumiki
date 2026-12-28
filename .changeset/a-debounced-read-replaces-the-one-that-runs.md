---
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

An effect that only reads, such as an `http.get` search, now gives up its running request under `policy=debounce` when the next one goes out, so a slow answer to an older query no longer replaces the newer one.

Neither the `.ok` nor the `.err` reducer runs for the request given up. An effect that may change something (`http.post`, `storage.write`, a capability of your own) runs to its end as before.
