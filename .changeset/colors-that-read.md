---
"@kumikijs/runtime": patch
---

The built-in colors read on what is behind them: `primary` is `#0063dc`, `muted` is `#6b6b6b`, a control's border stands out from the page, a `link` stays underlined under a theme, and the text of a `button` with a `bg` is black or white, whichever reads better on it.

A `color` on the `button` is used as written. The text stays the theme's where something shows through the `bg`, and where it is a gradient or a `var(…)`.
