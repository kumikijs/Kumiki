---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
"@kumikijs/vite": patch
---

`on-401` and `on-403` of `app.http` take the name of an effect that renews the sign-in: a request refused with that status waits for it and is sent again, and a reducer on `app.http-401`, `app.http-403` or `app.http-5xx` names the error and the effect that failed, as in `on=app.http-401($error, $effect)`.

- Every request refused while the effect runs waits for the same run, and is sent again once with the headers computed anew. Where the effect fails, each ends in its own `.err`.
- A server render leaves such a request to the page.
- A reducer that reads `$1`, `$2` or `$event` where its trigger names nothing is told how to name them.
