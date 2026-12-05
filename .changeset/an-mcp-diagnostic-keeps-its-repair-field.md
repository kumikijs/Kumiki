---
"@kumikijs/compiler": patch
"@kumikijs/mcp": patch
---

An MCP tool's JSON diagnostic now keeps the field `kumiki fix` decides its repair by (`unrendered`, `accessor`, `endedScope`, `laterScope`), so a client no longer has to match the message's wording.
