---
"@kumikijs/runtime": patch
---

Replaying a server-rendered page's log leaves a `log`, `toast` or `navigate` that an `app.init` result's reducer emitted to the later episode its result opened, instead of answering it inside the bootstrap too.
