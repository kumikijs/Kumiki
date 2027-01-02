# @kumikijs/benchmarks

Benchmark suites for Kumiki. Private workspace package; run via `pnpm --filter @kumikijs/benchmarks <script>`.

```
benchmarks/
├── size-comparison/        # How compact is Kumiki vs React?
│   ├── todomvc-react/      #   React baseline (App.tsx)
│   ├── scenarios/          #   4 edit scenarios (kumiki-modified / react-modified)
│   └── scripts/            #   measure.mjs · measure-scenarios.mjs · measure-ops.mjs · measure-delivered.mjs
├── edit-cost/              # What does changing an app cost in tokens, Kumiki vs React?
│   ├── apps/<name>/        #   one app in both languages, its change requests, its acceptance scenarios
│   ├── methods.mjs         #   what each way of writing one change costs by itself
│   ├── run.mjs             #   lets an agent make an app's change requests in one session
│   ├── score.mjs           #   scores a workspace; react-scenario.mjs drives the React side
│   ├── report.mjs          #   transcripts → results.json → the tables
│   ├── react-workspace/    #   the project the React apps are changed in
│   └── results.json        #   every recorded session: tokens, price, criteria met
├── agent/                  # What edit-cost and learning-cost share
│   ├── models.mjs          #   the three vendors behind one conversation, and their prices
│   ├── session.mjs         #   a workspace, its shell tool, the exchange with the model
│   ├── sandbox.sh          #   runs one command with no network and nothing but the workspace
│   └── install-tools.mjs   #   installs the CLI and the React toolchain the agents use
├── bundle-size/            # How many bytes does each example app ship?
│   ├── measure.mjs         #   build every app (--bundle / --minify) → raw / gzip / brotli
│   ├── compare.mjs         #   base vs head as Markdown (the CI comment)
│   ├── budget.mjs          #   fails when an app is over its bytes in budget.json (a CI step)
│   └── report.mjs          #   pure counting + rendering (+ report.test.mjs, measure.test.mjs)
├── reactivity/             # How costly is a re-render? (runtime baseline)
│   ├── reactivity-cost.mjs #   nodes created + render time across app sizes
│   ├── keyed-move-cost.mjs #   children moved per reorder of a keyed list
│   ├── fill-cost.mjs       #   time one run takes to fill a Map, a Set or a List
│   └── stats.mjs           #   median / p90 / stddev of the timing sample (+ stats.test.mjs)
└── learning-cost/          # Can an LLM write Kumiki from the spec, with and without the CLI?
    ├── summary.md          #   cross-vendor results + methodology (read this)
    ├── run.mjs             #   runs one vendor's model on one task, with or without the CLI
    ├── eval.mjs            #   scores .kumiki files: parse / typecheck / build / smoke + LOC / tokens
    ├── acceptance.mjs      #   runs each task's hidden acceptance scenarios against its outputs
    ├── v1-pomodoro/        #   ~60 LOC
    ├── v2-kanban/          #   ~200 LOC
    ├── v3-issue-tracker/   #   ~700 LOC
    ├── v4-project-management/  # ~1000 LOC
    ├── v5-synced-notes/    #   ~300 LOC, every action an HTTP effect
    └── v6-change-request/  #   three changes to v4's 990-line reference
        ├── task-spec.md / task-spec.ja.md   # the requirements given to the model
        ├── acceptance/*.scenario.json       # one hidden scenario per criterion
        ├── reference/app.kumiki             # meets every criterion (v3 on)
        ├── base.kumiki                      # the program v6 asks to change
        ├── smoke.http.json                  # the answers smoke gets (v5)
        └── results/
            ├── <Vendor>[-toolchain]/        # Claude, GPT, Gemini; -toolchain had the CLI
            │   ├── output.kumiki
            │   └── run.json                 # commands, tokens, price, CLI version (v3 on)
            ├── eval.json
            └── acceptance.json
```

v1 and v2 also keep the prompts they were run with, `codex-prompt.txt` and `gemini-prompt.txt`; from v3 on, `run.mjs` writes the prompt.

## Size comparison (Kumiki vs React)

Two apps, each written in both languages: TodoMVC (`packages/examples/apps/02-todomvc/app.kumiki` and `size-comparison/todomvc-react/src/App.tsx`) and a project board of about a thousand lines (`learning-cost/v6-change-request/base.kumiki` and `edit-cost/apps/project-board/react/src`, 26 files). Deterministic — re-run any time.

```sh
pnpm --filter @kumikijs/benchmarks measure            # whole-file: LOC / chars / cl100k / o200k, React÷Kumiki ratios
pnpm --filter @kumikijs/benchmarks measure:scenarios  # per-scenario patch sizes (lines / chars / tokens)
pnpm --filter @kumikijs/benchmarks measure:ops        # Kumiki edit cost: full-file vs unified-patch vs op-stream
pnpm --filter @kumikijs/benchmarks measure:delivered  # what a browser downloads for each pair (needs the runtime built)
```

Tokenized with `gpt-tokenizer` (cl100k_base / o200k_base). Latest headline: TodoMVC is ~1.4× fewer tokens and ~2× fewer lines in Kumiki; the project board is 1.5× fewer lines and about as many tokens.

## Edit cost (what changing an app costs)

Two apps, the pairs above, each with the change requests a user would make one after the other. `edit-cost/apps.test.mjs` keeps the two sides level: before the requests they meet the same acceptance scenarios and miss the same ones.

**By itself.** What one change costs when nothing is read or written but what the method needs: print the touched files again (`rewrite`), swap text with a script (`replace`), or list, view and patch whole definitions (`cli`, Kumiki only). Deterministic; each edit is applied and compared with the changed program.

```sh
pnpm --filter @kumikijs/benchmarks measure:methods
```

**By an agent.** A model gets a shell in a workspace with the app and its toolchain, and the requests one at a time in one session. How it reads, edits and checks is up to it. After every request the workspace is scored by acceptance scenarios the agent never sees. The setups:

| Setup | The project |
|---|---|
| `react` | the React app, `npm run build` named as what checks it |
| `react-tests` | the same, and a note that a change is done when a test that drives it passes |
| `kumiki` | the Kumiki app and the skill users install (`skills/kumiki/SKILL.md`) |
| `kumiki-cli` | the same, and a note to read and change one definition at a time with the CLI's verbs |

```sh
pnpm build
pnpm --filter @kumikijs/benchmarks install-tools ~/bench-tools
export BENCHMARK_TOOLS=~/bench-tools EDIT_COST_TRANSCRIPTS=~/bench-transcripts
pnpm --filter @kumikijs/benchmarks edit-cost project-board kumiki-cli claude-sonnet-5-6 1
pnpm --filter @kumikijs/benchmarks edit-cost:report ~/bench-transcripts   # rewrites results.json (then `pnpm format`)
pnpm --filter @kumikijs/benchmarks edit-cost:report                       # prints the recorded tables
```

The agents' commands run in `agent/sandbox.sh`, which needs Linux (WSL will do) and root to set up; the commands themselves run as a user without privileges, with nothing of the host in reach but its programs. The models are reached with `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `GEMINI_API_KEY`, or through a Cloudflare AI Gateway that holds the keys (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_GATEWAY_ID`, `CLOUDFLARE_AI_GATEWAY_TOKEN`). A run spends real money: a session of the recorded matrix cost $0.06 to $0.77.

What to know before reading the numbers:

- **One harness, not the vendors' own agents.** Every model has one `bash` tool and a short system prompt, at its default reasoning effort. Claude Code, Codex and the like have edit tools of their own, which would change both languages' numbers.
- **The price is the list price** in `agent/models.mjs`, with what the vendor's cache gave. New input is what was not read from the cache.
- **Kumiki's documentation is read anew in every session**, since no model knows the language; React's is in the training data.
- **The project board's React side was written for this benchmark** after the Kumiki one, against the same acceptance scenarios.
- **Three runs per cell** show the spread, not a rate.
- **Every session that ended counts.** One stopped at the limit of 60 replies for a request misses the criteria of the requests it did not reach. Only a session that broke off, for a lost connection say, is left out, and `attempt` in `results.json` says when a session was run again. In the recorded take none was stopped. Seven Gemini sessions that broke off at its per-minute quota were run again before `attempt` was recorded, and the two with `attempt: 2` were run again because their sandbox had no `/dev/fd`.

## Bundle size (what each example ships)

Builds every `packages/examples/apps/*/app.kumiki` the two ways `kumiki build` ships it and counts the bytes a browser downloads: `--bundle` (app + runtime linked into one file) and `--minify` (`app.js` beside the `runtime/` modules it imports, each cut down to what the app uses and compressed on its own because each is its own response). gzip at level 9 and brotli at quality 11 — what a precompressed static deploy serves.

```sh
pnpm --filter @kumikijs/benchmarks measure:bundle                       # table to stdout
node packages/benchmarks/bundle-size/measure.mjs --out head.json        # also write the report
node packages/benchmarks/bundle-size/measure.mjs --root ../other-checkout --out base.json
node packages/benchmarks/bundle-size/compare.mjs base.json head.json   # base vs head, Markdown
node packages/benchmarks/bundle-size/budget.mjs head.json               # exits 1 when over budget
```

Requires the checkout's runtime built (`pnpm --filter @kumikijs/runtime build`, or a whole `pnpm build`): `kumiki build` links its prebuilt `dist/modules`, while the CLI and compiler run from `src`. `--root` measures another checkout with that checkout's own CLI and runtime, which is how the `Bundle size` workflow (`.github/workflows/bundle-size.yml`) compares a PR's merge commit against its first parent (the base-branch commit it was merged onto) and posts the table as a PR comment.

`budget.json` maps an app to the most bytes its gzipped `--bundle` build may take, and the workflow fails a PR that takes one over it. Only the counter has a budget: it uses the least of the runtime, so its size is what every app pays before it uses anything. An app with no budget can grow freely, and its growth is read from the table.

When a PR is over budget, first look at whether the bytes belong in every app. Runtime code that only some apps reach should be one of the parts `mountCore` is handed (`CoreParts` in `packages/runtime/src/core/types.ts`), which the compiler imports only for an app that uses it (`CORE_PARTS` in `packages/compiler/src/builtins.ts`, and an export of `packages/runtime/src/parts.ts`). When every app does need them, raise the number in `budget.json` in the same PR, to the measured size plus a few hundred bytes, and say in the PR description what the bytes buy.

## Reactivity cost (runtime re-render baseline)

Quantifies how much work a state change costs. The original runtime tore the whole tile tree down and rebuilt it on every update, so a single-slot change recreated every DOM node even though one text node semantically changed; the tile-level keyed diff and the identity-preserving patch that replaced it now leave the mounted nodes in place and mutate the one text node. The harness mounts generated apps of increasing size in happy-dom and times single-slot updates, so the report shows both sides of that: `waste×` (nodes created ÷ nodes semantically changed) and the render-time distribution per app size (see `docs/spec/runtime.md`).

```sh
pnpm --filter @kumikijs/benchmarks measure:reactivity   # render ms (median / p90 / stddev / min / max) + nodes-recreated / waste× per app size
```

Requires the runtime + compiler dist bundles (`pnpm build` upstream, which Turborepo's `^build` handles). happy-dom is far faster than a real browser, so the absolute times are a floor, not a ceiling; what matters is the **shape** — whether the per-update cost stays decoupled from tile count. Read `median ms` next to `p90 ms`: a real regression moves both, a busy machine moves only the tail, and the run says so itself (a warning on stderr) when its tail detaches from its median. `stddev` is included but is dominated by isolated GC pauses, so it reads as a tail indicator rather than an error bar.

## Keyed reorder cost (how many children a new order costs)

The companion question for lists: keyed matching (`docs/spec/runtime.md`) says which mounted element belongs to which new child, but not how many of them have to be touched to produce the new order. Re-attaching a node blurs it, so a child moved for no reason loses focus, the caret, an open `<select>` and an in-flight IME composition — the state keyed matching exists to keep. The harness drives a keyed list through five transitions (unchanged / move one / insert at head / remove from the middle / reverse) and counts the container's own child mutations, separating **moves** (an element that was already on the page) from mounts and removals.

```sh
pnpm --filter @kumikijs/benchmarks measure:keyed-moves   # moves vs the hand-derived minimum vs the whole-sequence sweep, per list size
```

`minimum` is what the transition costs at best; `sweep` is what replaying the entire target sequence costs (one placement per child), which is what the runtime used to do. The run warns on stderr if any row sits above its minimum, and refuses to report at all if the keyed path was declined mid-measurement (it reads `onDiagnostic`, so a silent fallback cannot masquerade as a result). Note the timings are happy-dom's: its `insertBefore` scans the child array for the reference node where `appendChild` pushes, so a transition that moves nearly everything reads slower there than the sweep did while making one fewer move. That is the fake DOM's child storage, not the algorithm — `moves` is the number to read.

## Fill cost (how long filling a collection takes)

Indexing a list by id writes a `Map` one entry at a time, and a `Map` is a value: nothing that holds one may see it change. A run writes into the one copy it made (`docs/spec/runtime.md`), and this harness measures that the time follows the number of entries. It compiles one reducer for each way of filling (a `for` into a `Map`, a `Set`, a `List` and lists by key, a `fold` with `insert`, and `to-map`) and runs each over 1,250 to 20,000 records whose ids are as long as the ones `fresh` makes.

```sh
pnpm --filter @kumikijs/benchmarks measure:fills   # median / p90 per form and size, with the growth from half the size
```

`x2` is the median over the one at half the entries: about 2 is a linear cost, about 4 a quadratic one. The run warns on stderr when 10,000 entries take over 100 ms.

## Learning cost (LLM writes Kumiki from spec)

Each `vN-*/` task gives a model only its `task-spec.md` + `docs/spec/`, with or without the Kumiki CLI in the workspace. `eval.mjs` scores parse / typecheck / build / smoke and records LOC + token count; `acceptance.mjs` runs the task's hidden acceptance scenarios, `vN-*/acceptance/`, against each output.

```sh
# run one cell: a fresh workspace, the vendor's model, the output under results/
# ($BENCHMARK_TOOLS, the sandbox and the keys are the ones of the edit cost above)
pnpm --filter @kumikijs/benchmarks learning-cost v5-synced-notes GPT toolchain
# score outputs
pnpm --filter @kumikijs/benchmarks eval learning-cost/v3-issue-tracker/results/Claude/output.kumiki
pnpm --filter @kumikijs/benchmarks acceptance v3-issue-tracker
```

Cross-vendor results (Claude / GPT / Gemini), the protocol, and what the criteria leave out are in **[learning-cost/summary.md](./learning-cost/summary.md)**.

To refresh a cell, run it as above, re-run `eval` over the task's outputs into `results/eval.json` and `acceptance` over the task, and update the failures `packages/tests/src/benchmark-corpus.test.ts` pins.
