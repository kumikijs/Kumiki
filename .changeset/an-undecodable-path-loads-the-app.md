---
"@kumikijs/vite": patch
---

Opening or reloading a path that does not decode as a URL, such as `/items/100%`, on the Vite dev or preview server of a single-page app now loads the app instead of Vite's 404 (a 500 before Vite 7.1.8).
