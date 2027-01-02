---
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

A request that a newer one replaces under `policy=latest` or `latest-per-key` runs neither its `.ok` nor its `.err`, a request that timed out fails with the message `"timeout"` rather than `"aborted"`, and a cancelled request runs its `.err` at once whatever its provider answers.

- A second click on a button that loads something no longer shows the failure of the first request while the second one runs. A reducer that compared `$err.message` with `"aborted"` for this reason can leave that out; `http.cancel` still ends a request in its `.err` with `"aborted"`.
- A provider of a capability need not watch its `AbortSignal` for a cancel to work: what it answers after the abort is not used.
- A request that timed out is sent again by `retry` as before.
