---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

An app that declares no `/404` shows a built-in "Not found" page where no route matches, so `app.routes` no longer has to list one.

An app of one page, with no link and no navigation, is that page at every path. A declared `/404` renders as before, and a key that spells it another way, such as `"/404/"`, is reported. `E0001` loses its `missing-404` case, which `kumiki fix` repaired, and gains `no-route`, for an `app.routes` that renders no tile at all.
