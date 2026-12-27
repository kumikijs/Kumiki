---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

An `app.http` `timeout` or `credentials` that holds a value no request can take falls back to its default, and `console.error` names the field and the value.

A slot holding `0` or `NaN` for `timeout` aborted each request as it was sent, which read like a cancel, and a `credentials` other than `omit`, `same-origin` and `include` made the browser refuse the request. The `fetch` stand-in of the headless tiers refuses such a `credentials` too, as a browser does.
