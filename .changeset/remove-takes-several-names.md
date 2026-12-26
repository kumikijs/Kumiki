---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

`kumiki remove` and the `kumiki_remove` tool take several names and remove them as one op, so definitions that reference each other can go together without `--cascade`.

A reference from any other definition still refuses the op, and `kumiki patch revert` restores all of them. `removeDefs` is the function behind both. A remove's report has `cascaded`, the definitions taken beyond the ones named.
