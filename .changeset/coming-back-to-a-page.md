---
"@kumikijs/runtime": patch
---

Coming back to a page shows in every `input`, `textarea`, `select`, `check`, `switch`, `radio` and `slider` what its `slot` holds.

The browser put back the text the field had held as the page was left, while the `slot` started from its initial value, so a form sent an empty text for a field that looked filled in.
