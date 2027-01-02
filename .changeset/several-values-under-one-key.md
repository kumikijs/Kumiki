---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
"@kumikijs/vite": patch
---

A key of a `query`, a `Form` or a `Multipart` can hold a list, sent as the key once for each value (`query: {"tag": ["a", "b"]}` is `?tag=a&tag=b`), and `route.query-all` reads every value of a repeated key of the URL.

- The `query` of `link`, `navigate` and `navigate-replace` takes lists too, so `query: route.query-all` carries the query of the page over whole.
- `route.query` keeps holding the last value of a key that is repeated.
- `Route` has the field `query-all`. A route written in a program, and one stored before, may be without it: it then holds each value of `query`.
