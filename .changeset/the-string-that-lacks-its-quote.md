---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
"@kumikijs/vite": patch
---

A syntax error after a string that lacks its closing quote says where that string starts.

One missing `"` turns every later string inside out, so the error was reported at the last quote of the file and named nothing else.
