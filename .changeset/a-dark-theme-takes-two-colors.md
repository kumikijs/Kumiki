---
"@kumikijs/runtime": minor
---

A theme that gives only `bg` and `fg` is legible everywhere: controls, cards and the panels of `modal`, `drawer` and `popover` have the theme's background behind its text, and `select`, `skeleton`, `link` and `error` follow the theme too.

A theme with an `fg` and without a `surface` uses its `bg` for one, where it used white. One without a `primary` or a `danger` has its links and errors in a shade of the built-in blue and red that reads on its background. The HTML of `renderToString` carries the rules of the theme, so a page is served in the colours it has once it is hydrated; pass it a selector as `styleHost` for an app whose mount has one. `renderStylesToString(app)` answers the `<style>` of those rules by itself, for a host that renders a tile with `renderTileToString`, whose elements no longer carry them inline. `color-scheme` follows the theme, so the browser draws the calendar button of a date field, a scrollbar or a checkbox to match.
