---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
---

Removing or inserting a row in a `for` whose list repeats a value no longer moves the rows beside it, so they keep their focus, caret and typed text.

Rows of equal values were matched by their occurrence, so removing the first `7` of `[7, 3, 7]` gave its element to the other `7` and moved the `3`. The compiler marks rows of equal values alike, and the reconciler pairs them the way that moves the fewest, and of those the way in which the most keep the element their key names. Records, and variants with a payload, are matched by their place in the list, as before.
