---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

Props that were accepted and did nothing now work: a `page`'s `title` names the document, `scroll` takes `direction` and `max-height`, `skeleton` its `kind`, `popover` its `placement`, `justify` takes `evenly`, `input` its `min`, `max` and `pattern`, and every control `auto-focus` and, where it can be empty, `required`.

A `page`'s `title` follows the route and the state, and `renderToString` answers it as `title`. A prop no renderer has a use for is W0222 instead: `duration` on a `toast` tile (the `toast` effect has one), `readonly`, `placeholder`, `required` and `auto-complete` on a control without that state. Taking `min`, `max` or `step` off a `slider`, `max` off a `progress` or `rows` off a `textarea` now takes effect too, and a `skeleton`'s `h` below 60 is its height.
