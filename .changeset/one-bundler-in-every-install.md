---
"@kumikijs/cli": patch
---

`kumiki build --minify` and `--bundle` link through vite, so an install never holds a second copy of the native bundler.

The CLI depended on `rolldown` beside `vite`, which brings its own, and the two were one copy only while their ranges matched. `rolldown` is no longer a dependency of `@kumikijs/cli`.
