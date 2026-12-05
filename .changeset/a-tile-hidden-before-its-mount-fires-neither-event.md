---
"@kumikijs/runtime": patch
---

A `tile.mount` reducer that hides another tile the same render showed no longer makes that tile fire `tile.unmount` and then a `tile.mount` for a tile no longer on screen: it fires neither.

A render owed each new tile's `tile.mount` up front and fired them in turn. A
reducer's write renders at once, so when an earlier tile's reducer hid a later
one, that render fired the later tile's `tile.unmount` before its `tile.mount`,
and the stale `tile.mount` then ran for a tile already gone, leaving it counted
as mounted. Each event now fires only while the newest render still owes it,
and a tile a reducer shows mounts in tree order with the siblings still
waiting for theirs.
