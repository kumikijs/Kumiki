---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

The commands that write take `--author <agent-id>`, and the MCP tools that write an `author`, so agents that edit one program at the same time each keep to their own locks.

Without it, an edit is made by the agent the environment variable `KUMIKI_AUTHOR` names, or by `agent:local`, as before; the specification and `kumiki lock --help` now say so. A refused edit names the lock's owner and its pattern, and asks to have it unlocked or to edit another definition; it no longer says how to become the owner.

`touchedLockViolation` takes the agent as its fourth argument, and the editing functions an `author` option (`WriteOptions`).
