---
"@kumikijs/cli": minor
"@kumikijs/compiler": minor
"@kumikijs/mcp": patch
---

`kumiki fix` renames a misspelled section of a test's `given` or `expect` (`E0714`) to the one its message suggests.

The diagnostic carries the section in a new field, `nearestSection`, which the MCP tools pass on. It is set only when one section is nearest and the rename would not write that section twice.
