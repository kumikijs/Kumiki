---
"@kumikijs/cli": patch
"kumiki": patch
---

`kumiki dev` shows the last save when two come within 50 ms of each other.

The file watcher reported the first of them and dropped the other, so the page kept an app, or an error, that the file no longer had.
