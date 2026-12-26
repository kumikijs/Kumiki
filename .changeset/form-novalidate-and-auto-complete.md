---
"@kumikijs/runtime": patch
---

A `form`'s `novalidate` and `auto-complete` reach the page, where both were accepted and did nothing.

`novalidate=true` sets the attribute, so a submit the browser's own validation would stop reaches the `ui.submit` reducer. Both are written by the DOM and the server renderer, and follow a change of their value.
