---
"@kumikijs/cli": minor
"@kumikijs/compiler": minor
"@kumikijs/mcp": patch
---

`kumiki fix` renames a misspelled section of a test's `given` or `expect` (`E0714`) to the one its message suggests.

The diagnostic carries the section in a new field, `nearestSection`, which the MCP tools pass on. It is set only when the key is one section misspelled or cut short, and the clause would hold with that section. When the rename leaves the test that `--auto-patch` names failing, the outcome is `test-changed`: the program is not patched to match a test that had not run with that section before.
