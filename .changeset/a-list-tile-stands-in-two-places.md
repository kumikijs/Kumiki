---
"@kumikijs/compiler": patch
---

A tile whose body is a `for` can stand in two places under one parent (`column(Items, Items)`): each place keys its own nodes, where every re-render after the first used to panic in reconcile, and an element that moves from one place to the other is created anew there.
