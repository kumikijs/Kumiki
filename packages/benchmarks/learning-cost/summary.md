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

`run.mjs <task> <vendor> <track>` builds a fresh workspace, lets the vendor's
model work in it, and records `vN-*/results/<Vendor>[-toolchain]/output.kumiki`
and `run.json`: duration, tokens and their list price, every command the agent
issued (cut at 400 characters), the `kumiki` ones counted by verb, and on the
toolchain track the CLI's version. One run per cell, each in a fresh session.
`run.mjs` exits 1, and leaves the recorded cell alone, when the session fails
on the way.

- **One harness for every model** (`../agent/`): one `bash` tool whose commands
  run in a sandbox that holds the workspace and, on the toolchain track, the
  CLI. There is no network, and nothing else of the repository is there to
  read: no `reference/`, `acceptance/` or other output. A command's output is
  cut at 30,000 characters, so a long spec document takes several reads.
- **Models**: Claude Sonnet 5.6, GPT-6.2 Sol and Gemini 4 Hydrogen, one of each
  vendor in the same price class, all at reasoning effort `high`. They are the
  models of the edit cost benchmark too.
- **The CLI** on the toolchain track is `kumiki` 0.15.0, packed from commit
  `cedc8223`, whose `docs/spec/` the workspaces hold. Its compiler scores the
  outputs.
- **What changed since the last take**: the models, the CLI, the spec and the
  harness. That take ran Claude Opus 5.5, `gpt-6.1-terra` and Gemini 4 Neon in
  their vendors' own command-line agents with `kumiki` 0.4.1, so a difference
  between the two takes is no measure of any one of them. Its record is in this
  file's git history.

## Results

Acceptance criteria passed:

| Task | Claude | Claude + CLI | GPT | GPT + CLI | Gemini | Gemini + CLI |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| v3 Issue Tracker | 17/17 | 17/17 | 17/17 | 17/17 | 17/17 | 17/17 |
| v4 Project Mgmt | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 |
| v5 Synced Notes | 14/14 | 14/14 | 14/14 | 14/14 | 14/14 | 14/14 |
| v6 Change Request | 30/30 | 30/30 | 30/30 | 30/30 | 30/30 | 30/30 |

Build, size and effort:

| Task | Run | build | smoke | LOC | cl100k | minutes | tokens in | tokens out | USD | `kumiki` calls |
|---|---|:--:|:--:|---:|---:|---:|---:|---:|---:|---:|
| v3 | Claude | ✅ | ✅ | 641 | 4,658 | 2.1 | 755k | 20.2k | 0.71 | — |
| | Claude + CLI | ✅ | ✅ | 449 | 4,761 | 1.7 | 628k | 16.6k | 0.51 | 8 |
| | GPT | ✅ | ✅ | 684 | 6,109 | 2.0 | 693k | 10.1k | 0.41 | — |
| | GPT + CLI | ✅ | ✅ | 591 | 6,398 | 3.8 | 1,660k | 17.2k | 0.60 | 26 |
| | Gemini | ✅ | ✅ | 841 | 6,619 | 3.2 | 2,753k | 40.1k | 0.78 | — |
| | Gemini + CLI | ✅ | ✅ | 841 | 6,968 | 3.5 | 3,560k | 29.2k | 0.75 | 21 |
| v4 | Claude | ✅ | ✅ | 795 | 7,576 | 3.3 | 985k | 34.0k | 0.99 | — |
| | Claude + CLI | ✅ | ✅ | 786 | 8,224 | 2.7 | 854k | 27.1k | 0.75 | 12 |
| | GPT | ✅ | ✅ | 922 | 10,122 | 2.8 | 643k | 14.2k | 0.46 | — |
| | GPT + CLI | ✅ | ✅ | 907 | 11,767 | 4.9 | 2,056k | 22.9k | 0.69 | 30 |
| | Gemini | ✅ | ✅ | 1,366 | 11,806 | 5.3 | 5,585k | 64.8k | 1.58 | — |
| | Gemini + CLI | ✅ | ✅ | 1,214 | 10,643 | 3.5 | 3,398k | 42.8k | 0.86 | 20 |
| v5 | Claude | ✅ | ✅ | 254 | 1,993 | 1.8 | 504k | 16.3k | 0.53 | — |
| | Claude + CLI | ✅ | ✅ | 264 | 2,380 | 1.7 | 482k | 14.7k | 0.41 | 6 |
| | GPT | ✅ | ✅ | 278 | 2,358 | 1.2 | 590k | 5.6k | 0.33 | — |
| | GPT + CLI | ✅ | ✅ | 300 | 2,647 | 3.6 | 1,900k | 15.9k | 0.63 | 32 |
| | Gemini | ✅ | ✅ | 259 | 1,997 | 2.9 | 2,935k | 32.7k | 0.74 | — |
| | Gemini + CLI | ✅ | ✅ | 235 | 1,887 | 2.9 | 1,870k | 33.6k | 0.59 | 17 |
| v6 | Claude | ✅ | ✅ | +55 −4 | 10,730 | 0.9 | 326k | 8.0k | 0.38 | — |
| | Claude + CLI | ✅ | ✅ | +54 −7 | 10,706 | 1.0 | 344k | 7.7k | 0.26 | 11 |
| | GPT | ✅ | ✅ | +54 −11 | 10,735 | 1.3 | 399k | 6.2k | 0.24 | — |
| | GPT + CLI | ✅ | ✅ | +52 −8 | 10,701 | 1.9 | 747k | 8.4k | 0.34 | 13 |
| | Gemini | ✅ | ✅ | +67 −10 | 10,802 | 1.9 | 964k | 17.9k | 0.33 | — |
| | Gemini + CLI | ✅ | ✅ | +58 −9 | 10,768 | 2.0 | 558k | 20.0k | 0.29 | 14 |

For v6, LOC is the lines the change added and removed against `base.kumiki`.
Tokens in counts every request's whole input, which is the conversation so far,
so most of it is read from the vendor's cache at a tenth of the price or less.
USD is that vendor's list price for all of it. A `kumiki` call is a command the
agent issued, the ones that print a skill or a spec document included.

### Reading the tables

- **Every program does what its criteria check.** All three models meet every
  criterion on both tracks, v5's effects included, where the last take's
  spec-track programs met 11, 0 and 9 of 14. The criteria no longer tell these
  models apart.
- **Each v5 program reads the second bind of an effect result as the input.**
  Reading it as the request key is what failed most of v5's criteria in the last
  take. Since then the spec names it the input and `check` types it. The models
  are new too, so this take does not say how much of the gain is the spec's.
- **The CLI makes two of the three models cheaper.** Without it an agent reads
  most of the spec; with it Claude and Gemini read the author skill and the
  parts of the spec it points to, and spend less on every task. GPT spends more
  on every task: it runs `check`, `smoke` and its own scenarios up to 32 times a
  session.
- **A change to a 990-line program stays small.** The six v6 runs take
  52–67 added lines and 4–11 removed, and none breaks one of the 23 criteria it
  had to keep.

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
- **v1 and v2** were run on the spec track only, by older models of each vendor,
  and keep those outputs and prompts (`codex-prompt.txt`, `gemini-prompt.txt`).
  Their criteria were written after the outputs, against the names all three
  share (the first `input` as the draft, the `Todo (0)` count), so the outputs
  meet them by construction: 5/5 and 9/9 show the criteria run, not that the
  outputs are right, and running the tasks again would not score a newer model
  fairly. From v3 on, the criteria come from the task's contract, and `run.mjs`
  writes the prompt.
- **Running it**: the commands are in `packages/benchmarks/README.md`.
- `packages/tests/src/benchmark-corpus.test.ts` re-checks every output against
  the current compiler and pins the ones it warns about.
