---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

A `navigate` whose literal path has a `{name}` that its literal `params` does not fill is now warned about (W0223).

`emit navigate({path: "/todos/{id}", params: {}})` went to the path `/todos/{id}`, braces and all. A computed path or `params` is not reported.
