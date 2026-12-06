---
"@kumikijs/runtime": patch
---

A tile that a `tile.mount` reducer hides before the tile's own `tile.mount` fires now fires neither event, instead of `tile.unmount` followed by a stale `tile.mount`.

A render owed each new tile's `tile.mount` up front and fired them in turn. A
reducer's write renders at once, so when an earlier tile's reducer hid a later
one, that render fired the later tile's `tile.unmount` before its `tile.mount`,
and the stale `tile.mount` then ran for a tile already gone, so the app's
reducers saw it mount last though it was off screen. The mirror case is fixed
the same way: a tile that a `tile.unmount` reducer shows again before the tile's
own owed `tile.unmount` fires now fires nothing and stays mounted, instead of
`tile.mount` followed by a stale `tile.unmount`. Each event now fires only while
the newest render still owes it.
