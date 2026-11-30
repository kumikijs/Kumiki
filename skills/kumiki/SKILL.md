---
name: kumiki
description: Write, debug and verify Kumiki programs (.kumiki files) — the declarative web app language. Use whenever you create or edit a .kumiki file, hit a Kumiki diagnostic (E0xxx / W0xxx), or need to prove a Kumiki app works. The instructions come from the installed kumiki CLI, so they match its version.
---

# Kumiki

The instructions for Kumiki ship with the `kumiki` CLI, so they always match the compiler you
run. Read them from it instead of relying on what you remember about the language:

```sh
kumiki skills get author    # before writing or extending a program
kumiki skills get debug     # when `kumiki check` reports a diagnostic, or the app misbehaves
kumiki skills get iterate   # to prove an app meets its requirements, with a scenario
kumiki explain E0201        # one diagnostic's rule and fix
kumiki spec language        # a spec document; `kumiki spec` lists them all
```

`kumiki skills` lists every skill with when to read it. No global install? Prefix each command
with `npx`. In the Kumiki repository itself, run `pnpm kumiki …` from the root. Over MCP
(`@kumikijs/mcp`), the tools of the same names answer the same: `kumiki_skills_get`,
`kumiki_explain`, `kumiki_spec_get`.

Whatever a skill says, never call a Kumiki app done on `kumiki check` alone: also run
`kumiki smoke`, and a scenario with `kumiki run` when there are requirements to meet.
