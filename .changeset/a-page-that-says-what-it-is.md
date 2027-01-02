---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"kumiki": minor
---

`kumiki build` writes what `app.meta` says into `index.html`, where a link preview finds it, and `app.meta` takes the language and the direction of the page as `lang` and `dir`.

The title, the description, `og:title`, `og:image` and the icon are in the page before its script runs. `kumiki dev` serves the same, and an app mounted in a page of your own gives the document its `lang` and `dir` where you have given none.
