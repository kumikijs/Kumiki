---
"@kumikijs/cli": patch
---

`kumiki build --minify` and `--bundle` link with vite's own copy of rolldown, so an install never holds a second native bundler.

The CLI depended on `rolldown` beside `vite`, which brings its own, and the two were one copy only while their ranges matched. `rolldown` is no longer a dependency of `@kumikijs/cli`.
