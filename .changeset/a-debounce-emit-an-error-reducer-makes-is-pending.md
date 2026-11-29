---
"@kumikijs/runtime": patch
---

Under `policy=debounce`, an emit an `app.error` reducer makes after a throw from the host's episode logger is now the pending request, which a later emit replaces and a cancel or unmount clears

When the host's episode logger threw as it recorded a debounced request's
`effect-start`, the dispatcher dropped the effect's pending timer after the
throw was reported. An `app.error` reducer runs as the throw is reported, so a
request it emitted again lost its place: its timer still fired, but a later emit
no longer replaced it, an `http.cancel` of its id and unmounting the app no
longer cleared it, and the request the throwing emit had replaced was released
a second time. The same request emitted by an `app.error` reducer after a throw
from the logger's `onCommit` or `onEpisode` hook, as a replaced timer is
released, was overwritten by the emit that replaced it and ran next to it. The
dispatcher now leaves the timers as the next emit should find them before
anything can report a throw, so the reducer's emit is the one pending. That
emit replaces the one whose release threw even when it leaves nothing pending,
because its own `effect-start` threw or the same report cancelled it, and a
report that disposes the app leaves nothing scheduled.
