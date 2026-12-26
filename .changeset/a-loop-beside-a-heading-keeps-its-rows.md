---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
---

A `for`, or a tile with a `{key: …}`, now keeps its rows' elements when it shares a container with children that have no key.

One child without a key turned keyed matching off for the whole container: a reorder patched every row in place without a report, and an insert rebuilt the container, heading included. The compiler now writes the place of each such child, and the reconciler matches it by that. A row edited where it stands keeps its element too, wherever its loop is: `xs[0] := xs[0] + 1` used to replace the row of a loop that was alone in its container. Two siblings with the same `{key: …}` are therefore a duplicate-key panic beside such a child too, where the key used to go unread.
