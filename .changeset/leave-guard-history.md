---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

Answering No to a leave guard leaves the browser's history as it was, for Back, Forward, a link and `navigate`, and a held link no longer changes the URL before it is answered.

The URL is written once the leave guards let the move through, so a browser that refuses the write, as in a sandboxed frame, no longer keeps the app on the page it was leaving: it moves on, and the effect still answers `err`.
