---
"@kumikijs/runtime": minor
---

Wide content no longer makes the whole page wider than the window: a long line of `code` scrolls in its own box, a word that is wider than its element breaks, and a column of a `grid` is no wider than its share.

- `cols: 2` is `repeat(2, minmax(0, 1fr))`, and a number in a list of `cols` is `minmax(0, …fr)`. A column that is to be as wide as its content is written `"auto"` or `"1fr"`.
- The words in a `row`, a `grid`, a `table`, what is as wide as its `"min-content"` and what its own `style` lays out as a row do not make their place narrower by breaking, so a `row` of many links still needs `wrap: true`.
