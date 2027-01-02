---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

Every command and MCP tool given one file of a program directory now names the directory to give in its place, where `check` and the other commands that only read reported errors that are not there.

The commands that write refused such a file already. A file that is a program of its own is accepted by all of them: one with an `app`, when it is the directory's only `.kumiki` file or another one there has an `app` too.
