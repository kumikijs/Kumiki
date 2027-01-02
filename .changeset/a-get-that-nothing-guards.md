---
"@kumikijs/compiler": minor
---

`kumiki check` warns of a `.get` in a tile that no `match` or `when(x.is-some, …)` guards, which panics the page while the value is `None` (W0238).
