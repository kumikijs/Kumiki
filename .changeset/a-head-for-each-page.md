---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"kumiki": minor
---

A `page` takes `description`, `og-image` and `canonical` beside its `title`, as expressions that follow the state, and `renderToString` returns the tags of the whole `<head>` as `head`.

A page that leaves one out has the one of `app.meta`. `renderToString` returns `lang` and `dir` for the `<html>` as well.
