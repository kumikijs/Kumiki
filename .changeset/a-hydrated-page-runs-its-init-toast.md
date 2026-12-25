---
"@kumikijs/runtime": patch
---

A `toast`, `confirm`, `navigate`, `log` or other standard effect emitted by `app.init`, or by a reducer of its results, now runs on the page that hydrates a server render; it used to run on neither side.
