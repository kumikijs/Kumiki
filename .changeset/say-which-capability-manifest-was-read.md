---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/vite": patch
---

Every command, the MCP tools and the Vite plugin say which `kumiki.caps.json` was read when a capability is unknown (`E0302`), and warn when a program passes only through one outside any project (`W0225`).

The manifest, or the directories searched, is now part of the `E0302` message, where `kumiki check`, `kumiki build` and the Vite plugin printed a note of their own and the other verbs printed nothing. `check` and `compile` take what `resolveCapabilityManifest` answers as `capabilities`, beside a plain list. The edit verbs (`add`, `replace`, `edit`, `rename`, `remove`, `patch`) now read the manifest too, so they no longer reject every edit of a program that uses a registered capability, and `kumiki test --watch` reads it again for each run. `describeCapabilitySearch` is gone from `@kumikijs/compiler/node`.
