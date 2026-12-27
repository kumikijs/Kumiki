---
"@kumikijs/cli": minor
---

`kumiki build --minify` cuts each `runtime/` module down to what the app uses of it, so the counter ships 16.7 KB gzipped where it shipped 27.3 KB, and the example apps 6–39% less.

The files keep the names the default build gives them, and what one holds depends only on what the app reaches in it, directly or through another module: an edit that reaches for nothing new leaves every `runtime/` file byte for byte the same, and one that does changes the files that hold what it reaches. Serve `runtime/` as `app.js` is served, revalidated and not immutable. The default build still copies the runtime's modules whole.

`buildFile` is exported: what `kumiki build` does, answering a report in place of printing. A program that does not lex or parse is an `E0000` diagnostic in that report, and `kumiki build` prints it as one, `error E0000 parse-error at 2:1: …`, where it printed the parser's throw.
