---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A theme can say with `color-scheme: "dark"` what the browser draws its own parts for, and the scrollbars of the window follow a theme too.

The runtime reads it from the theme's `colors.bg`, which it cannot where that is a gradient, an `oklch(…)` or another function. The `color-scheme` of a page is on its root element now, on the client and in a served page, since the browser takes the look of the window's scrollbars from there. A value that CSS does not have is W0224.
