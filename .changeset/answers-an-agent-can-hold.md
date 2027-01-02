---
"@kumikijs/mcp": minor
"@kumikijs/cli": minor
"kumiki": minor
---

The MCP tools answer about a program of any size in at most 32,000 characters, and say what they left out and how to get it.

- `kumiki_fix` and `kumiki_auto_patch` return the lines they changed, before and after, as `patches`, and the whole program only with `includeSource: true`. `compilePatches` holds the compile repairs that `kumiki_auto_patch` wrote.
- `kumiki_list` and `kumiki_refs` take a `from` to go on with a long list, and `kumiki_view` with dependencies keeps the nearest ones and names the others.
- `kumiki_check` puts the errors first where it has no room for all the diagnostics, and `kumiki_test` the failing tests.
- `kumiki_spec_get` takes `outline`, and answers a page that is too long with its headings.

`kumiki fix --auto-patch --apply` also prints the compile repairs that it wrote.
