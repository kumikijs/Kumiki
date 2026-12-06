---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

`get-or`, `or`, `map` and `filter` on a program's own union that names `Some` or `Ok` now answer on any other variant as they do on `None` or `Err`, instead of handing back the variant or a value of no type in the program.

With `type Outcome = Ok(Int) | Fail` holding `Fail`, `o.get-or(7)` wrote the
`Fail` itself into an `Int` slot, `o.or(Ok(3))` gave `Fail`, and
`o.map($1 + 1)` gave `{"_tag":"_tag1"}`. With `type Pick = Some(Int) | Skip`
holding `Skip`, `p.filter($1 > 0)` gave `{}`. Each passed `check`.

Now `get-or` gives the default and `or` the other value, and `map` and
`filter` give the receiver as it is (stdlib.md). The checker marks a `map` or
`filter` whose receiver is a program's own union, and the build reads that
receiver by its variant's tag, since at run time a variant cannot be told from
a `Map(Text, _)` holding a `"_tag"` key.
