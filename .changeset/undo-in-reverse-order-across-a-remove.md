---
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
---

`kumiki patch revert` can undo ops in reverse order across a `remove`: once the remove is undone, the ops made before it can be too.

Each op a revert logs now names the op it undoes (`reverts`), so the definition an undone `remove` put back is the one it took, for `patch revert` and `view --history` alike. A restore logged by an earlier version does not say so, and an op before it stays refused.
