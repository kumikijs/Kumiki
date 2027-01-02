---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

`save.running` says whether a request of the effect `save` is running, `remove.running(id)` asks about one input, and `policy=skip-while-running` drops an `emit` while one is, so a page needs no slot of its own for a button that waits.

- A request is running from its `emit` until its `.ok` or `.err`, the time it waits in `queue`, `debounce` or `retry` included. The page is updated when the answer changes.
- A test names the requests that run as it starts in `given.running`.
- In a page made by `renderToString`, a request that is left to the browser is running.
- Naming an effect where a value is expected is still E0103, and the message names `.running`.
