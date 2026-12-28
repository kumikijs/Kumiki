---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

Filling a `Map`, a `Set` or a `List` in a `for` or a `fold` takes time in proportion to its entries, and `List` has `to-map`, `group-by` and `to-set`.

Every write used to copy the whole collection, so indexing 10,000 records by a text id froze the page for ten to twenty seconds. A run now writes into the one copy it made, and a value read before a write still never changes. A write in a loop to a slot whose type has refinements inside checks what it wrote rather than the whole value again; a batch with a refused write is discarded as before.
