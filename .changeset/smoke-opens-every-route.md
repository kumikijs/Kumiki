---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/runtime": minor
---

`kumiki smoke` opens every route of the app, not only `/`, and names the page on which something broke.

Each route is opened as a first visit, with the initial state and empty storage. A route with a parameter is opened at the paths given with `--path /todos/1` (`paths` of the MCP tool `kumiki_smoke`), and is listed as `not visited` otherwise. The first line of the output says how many of the routes were opened. An app with a page that breaks as it opens, which passed before, now fails.
