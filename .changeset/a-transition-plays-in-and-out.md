---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

`transition` works on every tile, and a tile that a `when`, an `if`, a `match` or a `for` takes away now plays its transition out before it leaves the page.

Until then the tile takes no input and is hidden from assistive technology, one that comes back is there once, and `prefers-reduced-motion: reduce` takes it out at once. With a `transition` on one of them, the branches of an `if` or a `match` are tiles of their own, and a container keeps the elements of the children beside a conditional one.

A `transition` starts and ends at the look the tile's own style gives it, and runs beside a `motion` or a `spinner`'s turning. The new warning W0227 reports a `for` over records whose rows have a `transition` and no `key`, since the last row then plays out whichever is removed.

The keyed children of an `overlay`, a `modal`, a `drawer` and a `popover` keep their elements when one is moved, added or removed, as those of the other containers do. The `unplaceable-insert` reconcile diagnostic is gone, since nothing raises it any more.
