---
"@kumikijs/cli": patch
---

`kumiki check`, `build`, `smoke`, `run` and `test` now write their whole report before they exit with 1, so a reader slower than the CLI no longer loses the end of a long one.
