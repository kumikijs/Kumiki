---
"@kumikijs/runtime": patch
---

A custom element from `defineKumikiElement` mounts its app again when it is put back in the page, even when disposing the app threw as it was taken out.

Before, the element called its mount's `dispose()` and only then let go of the
mount. When `dispose()` threw, for instance because taking one of the app's
lifecycle listeners off the window threw, the element kept the mount it had
already disposed. Connecting it again saw that mount and returned, so the
element stayed empty until it was taken out and put back once more. Now it lets
go of the mount first and then disposes it. The throw still leaves
`disconnectedCallback`, where the platform reports it, and the next connect
mounts the app as after any disconnect.
