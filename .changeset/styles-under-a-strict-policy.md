---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"kumiki": minor
---

An app keeps its theme, hover states, motion and popovers under a `Content-Security-Policy` with no `'unsafe-inline'`.

A page that `kumiki build` writes has the styles of the app in sheets that the document adopts, which no policy refuses, and so has an element of `defineKumikiElement` with `shadow: true`. `mount`, `hydrate` and `defineKumikiElement` take `adoptStyles: true` for the same. What `renderToString` returns with a `nonce` has its styles in the one `<style>` with the nonce, and no `style` attribute. The spec has the strictest policy that an app runs under.
