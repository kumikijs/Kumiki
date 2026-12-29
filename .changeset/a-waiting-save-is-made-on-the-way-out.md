---
"@kumikijs/runtime": patch
---

A `storage.write` or `session.write` that a `debounce` or a `queue` still holds back is made as the page closes and as the app is disposed.

An edit saved with `policy=debounce(300ms)` was lost when the page closed within those 300 ms. What a
reducer on `app.stop` emits now launches after it, at once whatever its effect's policy, and the
attempt it is in goes on when the app is disposed.
