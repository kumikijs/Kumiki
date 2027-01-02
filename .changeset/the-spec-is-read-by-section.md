---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

`kumiki spec` reads the spec by page and by section, and searches it: `kumiki spec language/types refinement` prints one section, and `kumiki spec --search form error` the sections with all of the words.

The spec is now 72 short pages in 11 chapters, so a name has two parts, such as `language/types`; `kumiki spec language` lists the pages of that chapter, `kumiki spec` all of them with their sizes, and `--outline` the sections of one page. The links in what it prints, and in what `kumiki explain` prints, are names it takes, such as `language/types#refinement`. The MCP tools `kumiki_spec_list`, `kumiki_spec_get` and `kumiki_spec_search` take and answer the same names. Addresses of the old pages on kumikijs.dev lead to the new ones.
