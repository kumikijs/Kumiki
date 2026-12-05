---
"@kumikijs/runtime": patch
---

A `route.leave` guard's `confirm` that opens no dialog no longer leaves the move held with nothing to answer it: the move goes on as if the guard had not asked.

A guard's `confirm` held the move as it was emitted, before its dialog opened, and only that dialog could settle it. When the dialog never opened, the page kept showing the route it was leaving, no dialog asked anything, and only a later navigation replaced the held move. Three things keep the dialog from opening: the capability check refuses the `confirm` (`notification.show` missing from `app.caps`), a `mountCore` host installs no `confirm`, or the host's episode logger throws as it records the request starting. Each is still reported as a panic, as before.

Now only an open dialog holds the move. With no dialog opened while the guards run, the move is made, `route.enter` runs for the new route, and neither `onYes` nor `onNo` runs. When another guard of the same move did open its dialog, that dialog holds the move as before. routing.md and lifecycle.md say so.
