---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A `grid` takes a list for `cols` and `rows`, as in `cols: ["240px", 1]`, where a number is a share of the room left, and no longer draws three equal columns for it.

- `kumiki check` refuses an entry that is neither a text nor a number (E0201), and warns of a word that CSS reads as no size (W0224).
