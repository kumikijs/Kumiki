---
"@kumikijs/vite": minor
"@kumikijs/cli": minor
"kumiki": minor
---

A page opened or reloaded while the program has an error shows the app once a save repairs it, without a reload by hand.

This holds for `kumiki dev` and for a project of your own that uses `@kumikijs/vite`. Vite sends no update for a module that has never compiled, so such a page kept the first error it showed.
