---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

`kumiki refs`, `rename` and `remove --cascade` follow a slot or `fn` named in an arm, a container's child, a tile body or a tile-test's `expect`, where the checker reports it as E0128, instead of missing it.

```
slot total : Int = 2
slot c : Bool = true
tile P = column(text("a"), when(c, total))
# kumiki refs app.kumiki slot.total
# before: (no references to slot.total)
# after:  tile.P  app.kumiki:3
```

`rename` of the slot now rewrites `when(c, total)` too. The rename is still refused, now by the program's own E0128 at the new name rather than by an E0105 for `total`, a tile no program has. `remove --cascade` of the slot removes `tile.P` with it, where it used to be refused with that E0105. A builtin tile's name that a slot or `fn` has is that value's reference when written alone (`when(c, divider)` beside `slot divider`), as the checker reads it. A program's tile of the name, a builtin's call or prop block (`divider()`), and a binding in scope are no reference to the slot, as before.

`rename` also refuses a new name that would change what a name reads, and writes nothing: a rewritten read that would come to read a program tile, a builtin tile's call or a binding in scope, or a name already spelled the new way that would come to read the renamed definition. So the read in the arm cannot turn into one of a tile: beside `tile leaf = text("t")`, `kumiki rename app.kumiki slot.total leaf` exits 1 with `Cannot rename slot.total to leaf: tile.P reads it at 3:36, where leaf would read tile.leaf instead`. Renaming `slot.total` to `x` beside `for x in xs text(total)` used to write `text(x)`, a read of the loop variable, and is refused the same way.
