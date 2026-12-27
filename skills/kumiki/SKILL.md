---
name: kumiki
description: Write, change, debug, verify and embed Kumiki programs (.kumiki files) — the declarative web app language. Use whenever you create or edit a .kumiki file, hit a Kumiki diagnostic (E0xxx / W0xxx), need to prove a Kumiki app works, or put one into another page or project — also when the request never says "Kumiki" but the project has .kumiki files. The instructions come from the installed kumiki CLI, so they match its version.
---

# Kumiki

How to write Kumiki ships with the `kumiki` CLI, so it always matches the compiler you run. Read it
from the CLI instead of relying on what you remember about the language: the language moves
between versions, and what you remember may be older or newer than what is installed.

```sh
kumiki skills               # every skill this version ships, each with when to read it
kumiki skills get author    # before writing or changing a program
kumiki skills get debug     # when `kumiki check` reports a diagnostic, or the app misbehaves
kumiki skills get iterate   # to prove an app meets its requirements, with a scenario
kumiki explain E0201        # one diagnostic's rule and fix
kumiki spec                 # the spec documents; `kumiki spec language` prints one
```

Start from `kumiki skills`: a newer CLI lists skills this page does not name, and the list is what
is true for the version you have.

## Running the CLI

- Use the project's own copy, so that you compile with the version the project builds with:
  `npx kumiki …`, or the same through the project's package manager. In a project with a
  `package.json` that does not have it yet, add it as a dev dependency (`npm i -D kumiki`).
- With no project around the file, `npx kumiki …` fetches the CLI and runs it, and
  `npm i -g kumiki` puts `kumiki` on the PATH.
- It needs Node 24 or later.
- In the Kumiki repository itself, run `pnpm kumiki …` from the root.

Over MCP (`@kumikijs/mcp`), the tools of the same names answer the same: `kumiki_skills_list`,
`kumiki_skills_get`, `kumiki_explain`, `kumiki_spec_get`.

## Two rules, whatever a skill says

- Never call a Kumiki app done on `kumiki check` alone: also run `kumiki smoke`, and a scenario with
  `kumiki run` when there are requirements to meet. A program can typecheck and build, then throw
  or render nothing when it is used.
- Keep what proves the app works beside its source, in the project: the scenario, and any file the
  runs read. Whoever changes the app next, a person or an agent, runs them again; kept in a
  temporary directory, they are gone.
