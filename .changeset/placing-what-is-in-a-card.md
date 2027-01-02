---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

`gap`, `align` and `justify` stand the children of a `box`, `card`, `panel`, `region`, `form`, `fieldset` and `list` in a column, `align` on a `text`, `heading`, `label`, `link`, `markdown` and `table-cell` aligns its text, and on a tile where they do nothing `check` reports them.

They were taken on every tile and worked on a `column`, a `row`, a `page`, a `stack` and a `grid` only. Without one of them a `card` and the others lay out what is in them as before. W0222 is given for a `gap` on a `button`, a `wrap` on a `grid`, or an `align` on a tile of yours that renders neither.
