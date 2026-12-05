---
"@kumikijs/runtime": patch
---

A dialog another reducer opens while a move's `route.leave` guards run, such as an `app.error` reducer's, no longer holds the move, so its answer no longer decides the navigation.

Any `confirm` dialog that opened while the guards of a move ran held that move, whichever reducer emitted it: an `app.error` reducer fired by a guard's failed `confirm` or by a leave reducer's panic, or a `tile.mount` reducer fired by a leave reducer's render. The page then stayed on the route being left, and the answer to a question about something else made the move or put it back. Now only the dialog of a `confirm` one of the move's leave guards emitted holds it. Any other opens as a plain dialog whose answer runs `onYes` or `onNo` and moves nothing, and the move goes on as it would have without it. routing.md and lifecycle.md say so.
