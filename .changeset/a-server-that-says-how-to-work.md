---
"@kumikijs/mcp": minor
"@kumikijs/cli": minor
"kumiki": minor
---

The MCP server tells a client how to work with Kumiki, and refuses an argument that a tool does not have instead of ignoring it.

- `instructions` give the order: read the skill `author`, write with `kumiki_add` and `kumiki_replace`, then check, smoke and run a scenario, and explain a code.
- An unknown argument, such as `strict_a11y`, is refused with the closest one the tool has.
- Each tool has `readOnlyHint` or `destructiveHint`, so a client can run the ones that only read without asking.
- The server reports the version of its package.
