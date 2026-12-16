---
"@kumikijs/compiler": patch
---

A variant constructor written where a tile is expected — `column(text("a"), None)`, `when(c, Some(1))` — is now E0128 (a value that renders nothing), not E0105 "undefined tile".
