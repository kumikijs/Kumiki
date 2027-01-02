---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

An agent with only the MCP tools can begin a program, undo an edit, reserve definitions and write a build.

- `add` and `patch apply`, and their tools, begin a new program where there is no file at the path and its directory exists. They print the path of the program they began.
- `kumiki_revert` undoes edits by their ids, as `kumiki patch revert` does.
- `kumiki_lock` and `kumiki_unlock` reserve definitions for an agent and release them.
- `kumiki_build` writes the files of the app to an `outDir`, with the options of `kumiki build`.
