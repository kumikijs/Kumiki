---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
---

`policy=share` sends one request for the emits of one value while it runs, `share(fresh=30s)` sends none for 30 seconds after its `.ok`, and `emit load-user.refetch(1)` sends one all the same.

- The key is the value passed to `emit`, or that of an expression: `share($1.id, fresh=30s)`.
- The episode log has the new step `effect-skip` for an `emit` that a `policy` dropped (`share`, `skip-while-running`, `once` and `throttle`), with its `reason`. `kumiki replay` and the panel of `kumiki dev` show it.
- `expect.effects` of a test tells `load-user.refetch(1)` from `load-user(1)`.
- On a server, `policy=once` counts each value apart, as in the browser, and `policy=latest` and `latest-per-key` drop the result of a request that a newer one replaced.
