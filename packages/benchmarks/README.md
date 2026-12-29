# @kumikijs/benchmarks

Four benchmark suites for Kumiki. Private workspace package; run via `pnpm --filter @kumikijs/benchmarks <script>`.

```
benchmarks/
├── size-comparison/        # How compact is Kumiki vs React?
│   ├── todomvc-react/      #   React baseline (App.tsx)
│   ├── scenarios/          #   4 edit scenarios (kumiki-modified / react-modified)
│   └── scripts/            #   measure.mjs · measure-scenarios.mjs · measure-ops.mjs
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
    ├── run.mjs             #   runs one vendor's agent on one task, with or without the CLI
    ├── eval.mjs            #   scores .kumiki files: parse / typecheck / build / smoke + LOC / tokens
    ├── acceptance.mjs      #   runs each task's hidden acceptance scenarios against its outputs
    ├── transcript.mjs      #   reads the commands an agent ran out of its transcript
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
            ├── <Vendor>[-toolchain]/        # Claude, Codex, Gemini; -toolchain had the CLI
            │   ├── output.kumiki
            │   └── run.json                 # commands run, duration, tarballs (v3 on)
            ├── eval.json
            └── acceptance.json
```

v1 and v2 also keep the prompts they were run with, `codex-prompt.txt` and `gemini-prompt.txt`; from v3 on, `run.mjs` writes the prompt.

## Size comparison (Kumiki vs React)

The Kumiki baseline is `packages/examples/apps/02-todomvc/app.kumiki`; the React baseline is `size-comparison/todomvc-react/src/App.tsx`. Deterministic — re-run any time.

```sh
pnpm --filter @kumikijs/benchmarks measure            # whole-file: LOC / chars / cl100k / o200k, React÷Kumiki ratios
pnpm --filter @kumikijs/benchmarks measure:scenarios  # per-scenario patch sizes (lines / chars / tokens)
pnpm --filter @kumikijs/benchmarks measure:ops        # Kumiki edit cost: full-file vs unified-patch vs op-stream
```

Tokenized with `gpt-tokenizer` (cl100k_base / o200k_base). Latest headline: a Kumiki app is ~1.4× fewer tokens and ~2× fewer lines than the equivalent React.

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

Quantifies how much work a state change costs. The original runtime tore the whole tile tree down and rebuilt it on every update, so a single-slot change recreated every DOM node even though one text node semantically changed; the tile-level keyed diff and the identity-preserving patch that replaced it now leave the mounted nodes in place and mutate the one text node. The harness mounts generated apps of increasing size in happy-dom and times single-slot updates, so the report shows both sides of that: `waste×` (nodes created ÷ nodes semantically changed) and the render-time distribution per app size (see `docs/design/reactivity-v2.md`).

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
# run one cell: a fresh workspace, the vendor's agent, the output under results/
pnpm --filter @kumikijs/benchmarks learning-cost v5-synced-notes Codex toolchain
# score outputs
pnpm --filter @kumikijs/benchmarks eval learning-cost/v3-issue-tracker/results/Claude/output.kumiki
pnpm --filter @kumikijs/benchmarks acceptance v3-issue-tracker
```

Cross-vendor results (Claude / Codex / Gemini), the exact commands, and how each failure happened are in **[learning-cost/summary.md](./learning-cost/summary.md)**.

To refresh a cell, run it as above, re-run `eval` over the task's outputs into `results/eval.json` and `acceptance` over the task, and update the failures `packages/tests/src/benchmark-corpus.test.ts` pins.
