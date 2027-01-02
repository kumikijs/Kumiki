---
"@kumikijs/mcp": patch
---

An app that emits `log` or `analytics` no longer breaks the connection of `kumiki_smoke` and `kumiki_run_scenario`.

The MCP server speaks to its client over the standard output, and the app's lines went there too. They go to the standard error output now.
