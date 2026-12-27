# Learning-Cost Benchmark

The learning-cost tasks measure how well an LLM writes Kumiki it has never seen,
given **only the Kumiki spec and a task spec**. An output is scored twice:

- **Does it build?** parse, typecheck, build and `kumiki smoke` (`eval.mjs`).
- **Does it do what the task asks?** Each task from v3 on carries an acceptance
  contract in its task spec (element ids, button labels, effect names) and a set
  of hidden acceptance scenarios, `vN-*/acceptance/`, one per criterion. The
  model never sees them. `acceptance.mjs` runs each one on a fresh mount; the
  score is the number passed. v1 and v2 have criteria too, but they were
  written after the outputs (see [Notes](#notes)).

A full score means the program does what its criteria check, which is less
than everything the task asks: [What the criteria do not
score](#what-the-criteria-do-not-score) lists the gaps.

Each task is run on two tracks:

- **spec**: the workspace holds the task spec and `docs/spec/*.md`, nothing
  else. There is no compiler, so the program is written in one pass.
- **toolchain**: the same, plus the Kumiki CLI installed from tarballs. The
  agent may read the CLI's skills and run `check | build | smoke | run | test`
  as often as it likes and write its own scenarios, within 30 minutes.

The first track measures what the documentation teaches; the second, what the
documentation and the tools teach together, which is how Kumiki is meant to be
written.

## Tasks

| Task | What it asks | Criteria |
|---|---|---:|
| v1 Pomodoro | a timer, ~60 LOC | 5 |
| v2 Kanban | three columns of cards, ~200 LOC | 9 |
| v3 Issue Tracker | routes, filters, tags, comments, persistence, ~700 LOC | 17 |
| v4 Project Mgmt | projects, tasks, subtasks, list and board, ~1,000 LOC | 25 |
| v5 Synced Notes | every action goes through an HTTP effect that can fail, be retried, be superseded or sign the user out, ~300 LOC | 14 |
| v6 Change Request | change v4's reference solution (990 lines): add a status, undo a deletion, hide archived projects | 30 |

v6's 30 criteria are 23 of v4's, for what the change must not break, and 7 for
the change; `base.kumiki` scores 23/30. Every task from v3 on has a
`reference/app.kumiki` that meets all of its criteria, which
`packages/tests/src/benchmark-acceptance.test.ts` keeps true.

## Protocol

`run.mjs <task> <vendor> <track>` builds a fresh workspace under the system
temporary directory, writes the prompt (kept there as `prompt.txt`), runs the
agent, and records `vN-*/results/<Vendor>[-toolchain]/output.kumiki` and
`run.json`: duration, every command the agent issued, read from its transcript
(the workspace's path written `<workspace>`), the `kumiki` ones counted by verb,
and on the toolchain track each tarball's SHA-256. One run per cell, each in a
fresh session. Every recorded command stays inside the workspace: none reads
`reference/`, `acceptance/`, another run's output or the repository.
`run.mjs` exits 1, and leaves the recorded cell alone, when the agent itself
fails.

- **Reasoning effort is `high` for all three.** A first Codex pass at `low`, its
  CLI's configured default, failed v1 and v4 of an earlier take.
- **Claude**: Claude Code 2.1.332, Claude Opus 5.5 (`claude -p --model opus
  --effort high --safe-mode`). Tools `Read Write Edit Glob Grep`, plus `Bash`
  limited to `npx kumiki` on the toolchain track. `--safe-mode` leaves out the
  user's `CLAUDE.md`, skills, hooks and MCP servers.
- **Codex**: codex-cli 0.172.0, `gpt-6.1-terra` (`codex exec -s workspace-write
  -c model_reasoning_effort="high"`), one run at a time: concurrent runs could
  not start the Windows sandbox. It reads files through its shell.
- **Gemini**: agy 1.5.18, Gemini 4 Neon at high effort, which agy names as
  the model `gemini-4-neon-high` (`agy --sandbox --mode accept-edits`), one run
  at a time. Headless agy ends the session at the first command it refuses, so
  its allow-list holds the read-only commands (`ls`, `Get-Content`, …) besides
  `npx kumiki`, each alone on its command line.
- **The CLI** on the toolchain track is `kumiki` 0.4.1 (`@kumikijs/cli` 0.9.0,
  `@kumikijs/compiler` 0.14.0) packed from commit `fc0ade02c`. Each toolchain
  `run.json` records the tarballs' SHA-256s. Its compiler is the one that scores
  the outputs.
- **`kumiki guide` in the recorded runs.** That CLI served its skills and the
  spec as `kumiki guide`, which the recorded prompts name and the `kumiki`
  calls below count. The released CLI splits it into `kumiki skills`,
  `explain` and `spec`, and `run.mjs` now prompts with those; a re-take packs
  the tarballs from a commit that has them.

## Results

Acceptance criteria passed:

| Task | Claude | Claude + CLI | Codex | Codex + CLI | Gemini | Gemini + CLI |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| v1 Pomodoro | 5/5 | — | 5/5 | — | 5/5 | — |
| v2 Kanban | 9/9 | — | 9/9 | — | 9/9 | — |
| v3 Issue Tracker | 17/17 | 17/17 | 17/17 | 17/17 | 17/17 | 17/17 |
| v4 Project Mgmt | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 |
| v5 Synced Notes | 11/14 | 11/14 | 0/14 | 14/14 | 9/14 | 14/14 |
| v6 Change Request | 30/30 | 30/30 | 30/30 | 30/30 | 30/30 | 30/30 |

v1 and v2 were run on the spec track only, before the toolchain track existed.

Build, size and effort (v3–v6):

| Task | Run | build | smoke | LOC | cl100k | minutes | `kumiki` calls |
|---|---|:--:|:--:|---:|---:|---:|---:|
| v3 | Claude | ✅ | ✅ | 604 | 5,508 | 9.9 | — |
| | Claude + CLI | ✅ | ✅ | 540 | 4,596 | 9.0 | 3 |
| | Codex | ✅ | ✅ | 364 | 4,201 | 2.5 | — |
| | Codex + CLI | ✅ | ✅ | 215 | 3,844 | 3.5 | 18 |
| | Gemini | ✅ | ✅ | 979 | 7,766 | 6.3 | — |
| | Gemini + CLI | ✅ | ✅ | 915 | 7,213 | 9.2 | 16 |
| v4 | Claude | ✅ | ✅ | 949 | 8,810 | 16.6 | — |
| | Claude + CLI | ✅ | ✅ | 767 | 7,686 | 8.3 | 3 |
| | Codex | ✅ | ✅ | 455 | 6,714 | 3.1 | — |
| | Codex + CLI | ✅ | ✅ | 258 | 6,305 | 6.5 | 20 |
| | Gemini | ✅ | ✅ | 1,439 | 12,357 | 9.4 | — |
| | Gemini + CLI | ✅ | ✅ | 1,325 | 10,831 | 11.4 | 25 |
| v5 | Claude | ✅ | ✅ | 286 | 2,144 | 10.3 | — |
| | Claude + CLI | ✅ | ✅ | 268 | 1,965 | 11.5 | 4 |
| | Codex | ❌ E0001 | — | 251 | 2,126 | 1.7 | — |
| | Codex + CLI | ✅ | ✅ | 252 | 2,257 | 7.1 | 36 |
| | Gemini | ✅ | ❌ | 296 | 2,247 | 7.3 | — |
| | Gemini + CLI | ✅ | ✅ | 342 | 2,642 | 17.2 | 41 |
| v6 | Claude | ✅ | ✅ | +56 −11 | 10,716 | 3.5 | — |
| | Claude + CLI | ✅ | ✅ | +56 −8 | 10,727 | 3.7 | 3 |
| | Codex | ✅ | ✅ | +56 −11 | 10,714 | 1.0 | — |
| | Codex + CLI | ✅ | ✅ | +49 −10 | 10,678 | 1.9 | 8 |
| | Gemini | ✅ | ✅ | +68 −4 | 10,927 | 4.1 | — |
| | Gemini + CLI | ✅ | ✅ | +60 −4 | 10,829 | 6.7 | 13 |

For v6, LOC is the lines the change added and removed against `base.kumiki`.
A `kumiki` call is a command the agent issued, `guide` included; Claude's
count includes commands its allow-list refused because they chained another
command before `npx kumiki`.

### Reading the tables

- **Feature-heavy apps pass every criterion from the spec alone.** v3, v4 and
  the v6 change pass every criterion on the spec track for all three vendors.
  The contract names the ids and labels; the spec teaches the rest. The
  criteria cover the contract's main behaviours, not all of it (see below).
- **Effects are where the spec alone falls short.** On v5 the spec track loses
  3, 14 and 5 criteria. With the CLI, Codex and Gemini reach 14/14; Claude
  keeps its three failures.
  - All three vendors read the second bind of an effect result as what the spec
    then called it, the request key, where the runtime passes the effect's input.
    Claude and Gemini read `updateNote.err($error, $id)` as the note's id; the
    input is the whole `Note`, so a failed save never shows as failed, which
    fails 08, 09 and 14. The checker gave the bind no type then, so `check` and
    `smoke` were both clean.
  - Gemini also reads `createNote.ok($created, $tempId)` as the temporary id.
    The input is the new note's record, so the optimistic note is never
    swapped for the saved one (05, 06), and a later edit sends a `PUT` under
    the temporary id, which `smoke` reports. Claude's program keeps its
    temporary ids in a queue instead of reading them from the bind.
  - Codex's spec-track program reads the binds the same way
    (`createNote.ok($created, $temp)`, `updateNote.ok($saved, $id)`), but
    never runs: it routes no `/404`, which the spec then required of every app
    (E0001). The v5 task spec has no routes, and the rule is the kind a
    compiler run catches at once.
- **The CLI helps the agents that run the app.** Claude reads a guide and runs
  `check` once, which a wrong bind passed then. Codex and Gemini write their own
  scenarios and run them, up to 21 times on v5, and their v5 programs read the
  note's id out of the bind (`$request.id`, `$req.id`).
- **On the large tasks the tools shorten programs.** On v3 and v4 every
  toolchain program is shorter than the same vendor's spec-track one, and
  Codex's programs are the shortest: two-fifths of Gemini's lines or less, and
  a little over half its tokens.
- **A change to a 990-line program stays small.** The six v6 runs take
  49–68 added lines and 4–11 removed, and none breaks one of the 23 criteria it
  had to keep.

## Gaps this take surfaced

Each is filed against the spec or the tools, not the vendors:

- **The second bind of an effect result is the input, not the request key the
  spec named.** It cost Claude three v5 criteria on both tracks and Gemini
  five on the spec track, and Codex's spec-track program has it too, silently:
  the bind had no type, so nothing checked what it is used as. The spec now
  names it the input and `check` types it from `in=`, so each of the four
  programs, which this take scored as clean or as E0001 alone, is E0201 where
  it reads the bind as a key.
- **`retry=exponential(N, …)` counts attempts; the spec read as counting
  retries.** v5's task spec says "at most three attempts in all" to stay clear
  of it. The spec now says attempts.
- **A scenario's `state: {x: {}}` matches any map.** The acceptance criteria
  assert the DOM instead.

## What the criteria do not score

- **That a list shows status and priority (v3, v4).** The words are always in
  the DOM as filter options, so v3/06 and v4/10 check the title, and v4/19 the
  task and its `Advance` on the board, not its columns.
- **A create button that refuses an empty title (v3/04, v4/03, v4/09).** These
  click it with the title empty and expect nothing created. An output that
  disables the button, or marks the field required, would have the click
  refused and fail them, though it creates nothing. No recorded output does.
- **What the v4 contract leaves unstated.** 09 expects `Cancel` to land on the
  project page, and 20 a new task to start in `Backlog`. Every output does both.
- **Splitting tags on commas, in v4.** 08 sees the text of both tags, which one
  unsplit tag shows too. v3/17 removes the tags one at a time.
- **v5's timing and requests.** An acceptance mock answers at once, so
  `Saving` is never seen, and an add or a delete that waits for the server
  passes 05, 06, 10 and 11. A successful save shows `Saved`, as a loaded note
  already does, so 08 sees a save after a refused one. `latest-per-key`
  superseding is not exercised, and the mocks answer by effect name: the URL,
  method and body are seen only by `smoke`.
- **v6's "only the latest deletion can be undone".**

Earlier takes surfaced documented tiles that crashed at build and rules the spec
stated only by example; both were fixed. Their record, and the results of
earlier takes, are in this file's git history.

## Notes

- **One run per cell.** Model output is non-deterministic, so a single score is
  a sample, not a rate.
- **v1 and v2** keep their earlier spec-track outputs and prompts
  (`codex-prompt.txt`, `gemini-prompt.txt`). Their criteria were written after
  the outputs, against the names all three share (the first `input` as the
  draft, the `Todo (0)` count), so the outputs meet them by construction: 5/5
  and 9/9 show the criteria run, not that the outputs are right. From v3 on,
  the criteria come from the task's contract, and `run.mjs` writes the prompt.
- **Running it**: `pnpm --filter @kumikijs/benchmarks learning-cost <task>
  <vendor> <spec|toolchain>` runs one cell; the toolchain track installs the CLI
  from the tarballs in `$KUMIKI_TARBALLS`. `eval <files>` prints the rows of
  `results/eval.json` (redirect it there and run `pnpm format`), and
  `acceptance [tasks]` writes `results/acceptance.json`.
- `packages/tests/src/benchmark-corpus.test.ts` re-checks every output against
  the current compiler and pins the one that fails, Codex's spec-track v5.
