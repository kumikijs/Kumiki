---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"kumiki": minor
---

An app shown in a part of another page leaves the title, the `<head>` and the `<body>` of that page alone, and `dispose()` gives back everything an app has changed.

`mount` and `defineKumikiElement` take `document`, which says whether the page is the app's. Left out, it is `false` with `router: "memory"`, in a shadow root and for a custom element, where the app's theme now paints the element it is in and its `lang` and `dir` go there too. An app in an `<iframe>` of its own that uses `router: "memory"` needs `document: true` to keep the page's background and title.
