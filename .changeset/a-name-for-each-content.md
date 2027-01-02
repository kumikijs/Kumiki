---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

`kumiki build --minify` and `--bundle` write their scripts to `assets/` under names that hold a hash of what is in them, so a browser never runs an old file with a new one.

`--no-hash` keeps the names `app.js` and `runtime/`, `--hash` gives a build that is not minified the names too, and a `--module` keeps `app.js`. `--fallback 404.html` writes the page under a second name, for a host such as GitHub Pages that answers a path without a file with one.
