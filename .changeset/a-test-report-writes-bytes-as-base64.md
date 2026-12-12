---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

A failing test's report, a scenario's `state` failure line and the MCP scenario tool's final state write a `Bytes` as its base64 text and a non-finite `Float` as `NaN`, `Infinity` or `-Infinity`, where they used to print an object of byte indexes and `null`, and a scenario's `state` expects a `Bytes` as that same base64 text.
