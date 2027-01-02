---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

`kumiki smoke` and `kumiki run` end at an effect chain that never settles, and name the reducer that would run next.

Reducers that answer one another with nothing to wait for let no timer run, so both hung with no output, and an MCP server that ran one served nothing else. The run is cut after 10000 reducers in a row, as `kumiki test` cuts one. A chain that waits for a timer or a response is not cut.
