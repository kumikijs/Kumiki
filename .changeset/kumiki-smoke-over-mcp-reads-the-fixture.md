---
"@kumikijs/mcp": patch
---

`kumiki_smoke` given a `path` answers the program's HTTP requests from the `.http.json` beside it, as `kumiki smoke` does.

It read no fixture before, so it failed every app that sends a request. Given a `source` alone, it says that the run has no file to read a fixture from.
