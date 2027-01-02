---
name: kumiki-contribute
description: Change the Kumiki framework itself in this repository — the compiler, runtime, CLI, MCP server, spec or examples. Use when fixing a Kumiki bug, adding a language or runtime feature, or reconciling the spec with the implementation. For writing .kumiki programs, use the kumiki skill (`pnpm kumiki skills get author`) instead.
metadata:
  internal: true
---

# Contributing to Kumiki

`CLAUDE.md` and `CONTRIBUTING.md` are the rules; this is the order to apply them in.

## Writing or reading `.kumiki` in this repo

Run the skills from source, so they match the branch you are on:

```sh
pnpm kumiki skills               # the skills, each with when to read it
pnpm kumiki skills get author    # one of them
pnpm kumiki explain E0201        # a diagnostic's entry
pnpm kumiki spec language/types  # a page of the spec
```

## A bug

1. Reproduce it with the smallest program: a `packages/examples/regressions/<name>.kumiki` plus a
   `<name>.scenario.json` that pins the correct behavior (it fails now). Name it for the behavior
   it pins, without a number.
2. Add a regression test in the package that owns the bug (`packages/<pkg>/test/`), or
   `packages/tests/src/` only when it needs several packages together. Reuse the helpers in
   `test/helpers/`.
3. Fix it. If the spec and the implementation disagree, the spec wins unless the PR says why not.

## A feature

1. Acceptance criteria first, then tests, then code (t_wada-style TDD).
2. Update `docs/spec/` in both languages (`docs/spec/` and `docs/ja/spec/`).
3. Show it in a working example. Extend the one in `packages/examples/features/` that explains the
   feature it belongs to, or add `<n>-<name>.kumiki` under the next free number, with a row in
   `features/README.md` and `README.ja.md`.
4. If the change alters something a skill states — a diagnostic's fix, a CLI verb, a scenario
   field — update `packages/cli/src/skills/`. Diagnostic entries need no copy: `kumiki explain`
   reads them from `docs/spec/errors/`.

## The skills users install

What an agent is told about writing Kumiki lives in two places that ship at different times:

- `packages/cli/src/skills/*.md` ships with the CLI, at a release. This is where instructions go.
  A program or a scenario shown there in a fenced block is run by the CLI's tests, so a sample
  cannot drift from the compiler; a new skill is one more file, listed by `kumiki skills`.
- `skills/kumiki/SKILL.md` is what `npx skills add kumikijs/Kumiki` and the Claude Code plugin
  (`.claude-plugin/marketplace.json`) install, from the default branch — so an edit reaches users
  when it merges, before the release that carries the code beside it. Keep it to what holds for
  every released CLI: when Kumiki's skills apply, how to run the CLI, and that the list comes from
  `kumiki skills`. Anything that names a verb, a flag or a skill of one version belongs in the
  CLI's skills instead.

## Before the PR

```sh
pnpm exec turbo run typecheck test build && pnpm lint
```

- Add a changeset (`pnpm changeset`) for anything a user of a published package can observe; its
  first paragraph is one user-facing sentence.
- Branch from `dev`, and target `dev`.
