---
"@kumikijs/runtime": patch
---

A thrown value that throws again when it is read, such as a revoked Proxy, is reported to `console.error`, `app.error` and the episode log like any other.

Deciding whether it was a panic read it outside any `try`, so the read's own error escaped the dispatch and the original throw was lost.
