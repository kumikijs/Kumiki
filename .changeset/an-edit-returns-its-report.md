---
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
---

`addDef`, `replaceDef`, `editDef`, `renameDef` and `removeDef` from `@kumikijs/cli` each return the `EditReport` of the edit they made.

`describeEdit` takes that report as it is. `addDef`, `editDef` and `renameDef` returned the op's id alone, which is now `.opId` of the report; `replaceDef` and `removeDef` keep `opId`, `dropped` and `removed`, and add `op` and `qname`. What the commands and the MCP tools print is unchanged.
