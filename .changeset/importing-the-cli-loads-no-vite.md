---
"@kumikijs/cli": patch
---

Importing `@kumikijs/cli` no longer loads Vite: `startDevServer` loads it, and the Vite plugin, when it starts a server.

`dev.ts` imported both at the top, and the package index re-exports it, so every importer of `@kumikijs/cli` — the MCP server, a test that only wanted the harness — loaded Vite whether it started a dev server or not. Importing the index now takes about two thirds of the time it did.
