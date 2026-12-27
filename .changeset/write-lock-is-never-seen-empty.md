---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

A write verb that stalls for over 2 seconds while it takes a file's write lock no longer runs beside the writer that took the lock over, where one of the two edits could be lost.
