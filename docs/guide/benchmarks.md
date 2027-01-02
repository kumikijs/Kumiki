# Benchmarks

<script setup>
import ComparisonTable from "../.vitepress/theme/ComparisonTable.vue";
</script>

We wrote the same apps in Kumiki and in React and compared the size of the code, the size of what ships, and the tokens it takes to change them. We also measured whether models from three vendors can write Kumiki from its spec alone. The data and the scripts are in [`benchmarks`](https://github.com/kumikijs/Kumiki/tree/main/packages/benchmarks).

<ComparisonTable :groups="[
  { title: 'Code size', rows: [
    { label: 'TodoMVC, lines', kumiki: 133, react: 262 },
    { label: 'TodoMVC, tokens', kumiki: 1606, react: 2246 },
    { label: 'Project board, lines', kumiki: 830, react: 1255 },
    { label: 'Project board, tokens', kumiki: 10367, react: 10627 },
  ] },
  { title: 'What ships (gzip)', rows: [
    { label: 'TodoMVC', kumiki: 45.9, react: 70.7, unit: 'KB' },
    { label: 'Project board', kumiki: 53.3, react: 90.6, unit: 'KB' },
  ] },
  { title: 'The least a change has to read and write (relative cost, Kumiki edited by CLI)', rows: [
    { label: 'TodoMVC, React printed again', kumiki: 12501, react: 56877 },
    { label: 'TodoMVC, React by replacing', kumiki: 12501, react: 19302 },
    { label: 'Project board, React printed again', kumiki: 12666, react: 17756 },
    { label: 'Project board, React by replacing', kumiki: 12666, react: 9866 },
  ] },
  { title: 'What an agent spends in one session (both check behavior)', rows: [
    { label: 'TodoMVC, 4 changes', kumiki: 0.352, react: 0.179, unit: '$' },
    { label: 'Project board, 3 changes', kumiki: 0.335, react: 0.171, unit: '$' },
  ] },
]" />

Less is better in every row. The relative cost is the tokens read, plus five times the tokens written.

- **Kumiki takes less code and ships fewer bytes.** It is 1.5 to 2 times fewer lines, and 1.5 to 1.7 times fewer bytes for the browser. The gap in tokens closes as the app grows: at about 1,000 lines the two are nearly the same.
- **Editing by definition keeps a change small in a large file.** Changing one 990-line file this way costs a fifth of what printing the file again does.
- **Left to an agent, React is cheaper in total today.** The largest part of the difference is documentation: no model knows Kumiki yet, so each session reads how to write it.

## The apps

One small app and one larger one, each in both languages.

| | TodoMVC | Project board |
|---|---|---|
| Kumiki | 1 file, 133 lines | 1 file, 830 lines |
| React | 1 file, 262 lines | 26 files, 1,255 lines |
| Changes asked for | add a priority, tighten the length limit, add archiving, add a dark theme | add a status, undo a task deletion, hide archived projects |

Lines leave out blank ones and comments. Before the changes, both languages pass the same acceptance scenarios. The React side of the project board was written for this benchmark, after the Kumiki side.

## Code size

Tokens are counted with `gpt-tokenizer`.

| App | Written in | chars | lines | cl100k | o200k |
|---|---|---:|---:|---:|---:|
| TodoMVC | Kumiki | 5,640 | 133 | 1,604 | 1,606 |
| | React | 8,868 | 262 | 2,198 | 2,246 |
| | **React ÷ Kumiki** | **1.57×** | **1.97×** | **1.37×** | **1.40×** |
| Project board | Kumiki | 36,205 | 830 | 10,249 | 10,367 |
| | React | 40,711 | 1,255 | 10,321 | 10,627 |
| | **React ÷ Kumiki** | **1.12×** | **1.51×** | **1.01×** | **1.03×** |

What ships is the scripts and styles of a production build, in bytes. Kumiki's holds the parts of its runtime the app uses; the project board's React build holds React Router too.

| App | Written in | raw | gzip | brotli |
|---|---|---:|---:|---:|
| TodoMVC | Kumiki | 129,858 | 45,919 | 40,614 |
| | React | 228,257 | 70,746 | 60,903 |
| Project board | Kumiki | 189,255 | 53,257 | 46,765 |
| | React | 290,882 | 90,589 | 78,604 |

## The least a change has to read and write

There is more than one way for an AI to change a file. It prints a short file again in full, and swaps parts of a long one with a script, in Python for instance. In Kumiki it can also read and rewrite single definitions with the CLI. So we counted, for each way, only what has to be read and what has to be written.

- **Print again**: read the files that change, write them again in full.
- **Replace**: read the files that change, swap the lines that differ with a Python script.
- **CLI**: list the definitions with `kumiki list`, read the ones that change with `kumiki view`, rewrite them with `kumiki patch apply`.

| Changes | Written in | Way | Read | Written | Relative cost |
|---|---|---|---:|---:|---:|
| TodoMVC, all 4 | React | Print again | 9,032 | 9,569 | 56,877 |
| | | Replace | 9,032 | 2,054 | 19,302 |
| | Kumiki | Print again | 6,464 | 6,878 | 40,854 |
| | | Replace | 6,464 | 1,585 | 14,389 |
| | | **CLI** | **2,186** | **2,063** | **12,501** |
| Project board, all 3 | React | Print again | 2,786 | 2,994 | 17,756 |
| | | **Replace** | **2,786** | **1,416** | **9,866** |
| | Kumiki | Print again | 10,377 | 10,793 | 64,342 |
| | | Replace | 10,377 | 1,314 | 16,947 |
| | | CLI | 2,966 | 1,940 | 12,666 |

The counts are o200k tokens. The relative cost adds them up with a written token at five times the price of a read one, which is the ratio of all three models measured below.

- **Between single files, the CLI is the cheapest way.** On TodoMVC it costs 4.5 times less than printing the React file again, and 1.5 times less than replacing text in it.
- **React split into files is cheaper to change by replacing text.** On the project board, 5 of its 26 files are all there is to read, which comes out 1.3 times cheaper than the Kumiki CLI.
- **What the CLI saves is reading.** It writes more than a replacement does, because it sends whole definitions where a replacement sends the lines that differ. In return, it refuses a change that adds an error before anything is written.

As diffs, the changes themselves are this big. Kumiki's are smaller in total, and React takes fewer tokens to add the priority and the archiving:

| TodoMVC change | Written in | +lines | −lines | chars | cl100k |
|---|---|---:|---:|---:|---:|
| Add a priority | Kumiki | 4 | 4 | 582 | 177 |
| | React | 8 | 3 | 469 | 146 |
| Tighten the length limit | Kumiki | 1 | 1 | 100 | 30 |
| | React | 3 | 3 | 400 | 106 |
| Add archiving | Kumiki | 19 | 11 | 1,554 | 444 |
| | React | 27 | 9 | 1,461 | 413 |
| Add a dark theme | Kumiki | 25 | 6 | 1,319 | 401 |
| | React | 48 | 12 | 2,153 | 638 |
| **Total** | **Kumiki** | **49** | **22** | **3,555** | **1,052** |
| | **React** | **86** | **27** | **4,483** | **1,303** |

## Left to an agent

An agent does more than the change: it reads documentation, checks that the app works, and tries again when it does not. So we gave models from three vendors the requests one at a time, in one session. All they have is a shell; how to read, edit and check is up to them.

There are four setups:

- **React**: the project names `npm run build` as its check.
- **React + tests**: every change has to come with a test that drives it.
- **Kumiki**: the skill users install, as it is. It asks for a scenario that drives each change.
- **Kumiki + CLI edits**: the same, and a note not to print the whole program but to edit it by definition with the CLI.

What one session costs, as the mean of three runs at list price:

| App and requests | Model | React | React + tests | Kumiki | Kumiki + CLI edits |
|---|---|---:|---:|---:|---:|
| TodoMVC, 4 requests | Claude Sonnet 5.6 | $0.09 | $0.09 | $0.25 | $0.23 |
| | GPT-6.2 Sol | $0.07 | $0.10 | $0.27 | $0.31 |
| | Gemini 4 Hydrogen | $0.26 | $0.34 | $0.54 | $0.68 |
| | **Mean of the models** | **$0.14** | **$0.18** | **$0.35** | **$0.41** |
| Project board, 3 requests | Claude Sonnet 5.6 | $0.10 | $0.14 | $0.22 | $0.24 |
| | GPT-6.2 Sol | $0.09 | $0.12 | $0.29 | $0.31 |
| | Gemini 4 Hydrogen | $0.26 | $0.25 | $0.49 | $0.55 |
| | **Mean of the models** | **$0.15** | **$0.17** | **$0.34** | **$0.37** |

"React + tests" and "Kumiki" are the pair on equal terms, since both check what the app does. Between those two, Kumiki costs about twice as much as React on either app, and 1.6 to 2.6 times as much by model.

Where the tokens go, averaged over the models:

| App | Setup | Cost | Replies | Tokens written | Docs | Program | Tools | Requests met |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| TodoMVC | React | $0.14 | 15.2 | 9,407 | 15 | 6,090 | 2,001 | 36/36 |
| | React + tests | $0.18 | 17.0 | 12,418 | 15 | 5,797 | 2,353 | 36/36 |
| | Kumiki | $0.35 | 25.6 | 13,305 | 34,207 | 3,909 | 6,682 | 36/36 |
| | Kumiki + CLI edits | $0.41 | 33.3 | 14,475 | 32,926 | 2,463 | 6,489 | 36/36 |
| Project board | React | $0.15 | 15.9 | 8,210 | 14 | 11,329 | 1,603 | 27/27 |
| | React + tests | $0.17 | 15.6 | 9,485 | 16 | 12,506 | 2,183 | 27/27 |
| | Kumiki | $0.34 | 22.7 | 13,513 | 19,020 | 14,720 | 7,501 | 25/27 |
| | Kumiki + CLI edits | $0.37 | 27.8 | 15,140 | 23,476 | 6,654 | 10,466 | 27/27 |

"Docs", "Program" and "Tools" split the tokens that commands printed (o200k) by what they came from. "Tokens written" include reasoning.

- **Documentation is the largest part of the difference.** The models learned React in training, and read how to write Kumiki from its skills and spec in every session. Reading it is about 68% of the gap to React + tests on TodoMVC and about 39% on the project board. Most of it is read for the first request, so on TodoMVC the gap closes from 3.0 times at the first request to 1.2 times at the fourth. On the project board it stays at about 2 times throughout.
- **Editing by CLI does cut how much of the program is read.** Asked to edit by CLI, agents had 6,654 tokens of the project board printed instead of 14,720, less than the 11,329 of React.
- **No model edits by CLI unless it is asked to.** Of the 18 sessions that had only the skill, 1 used an editing command. The others replaced text with a script, as in React. Asked to use the CLI, agents spent more on finding out how its commands work, and the mean cost did not go down.
- **250 of the 252 requests were met.** The two that were not are one session, where Claude changed the Kumiki project board. A statement on the line after an `if … then` ran only when the condition held, and deleting a project stopped working.

Before you read more into the numbers:

- The agent is a plain one made for this benchmark. It has none of the editing tools that Claude Code or Codex bring.
- Each cell is three runs, which shows a tendency and not a rate. No session was stopped early. Nine that ran into a vendor's rate limit or a gap in the sandbox were run again from the start.
- The longer a session, the less the documentation read at its start weighs. These end after three or four requests.

## Learning cost (writing Kumiki from the spec)

Each model got a task and the Kumiki spec, and nothing else, and wrote one app. In the "+ CLI" columns it also had the Kumiki CLI and its skills. Acceptance scenarios the model never saw score the result. Criteria met:

| Task | Size | Claude | Claude + CLI | GPT | GPT + CLI | Gemini | Gemini + CLI |
|---|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Issue tracker | ~700 lines | 17/17 | 17/17 | 17/17 | 17/17 | 17/17 | 17/17 |
| Project board | ~1,000 lines | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 |
| Notes synced over HTTP | ~300 lines | 14/14 | 14/14 | 14/14 | 14/14 | 14/14 | 14/14 |
| Change to a 990-line app | 3 requests | 30/30 | 30/30 | 30/30 | 30/30 | 30/30 | 30/30 |

What writing one app costs:

| Task | Size | Claude | Claude + CLI | GPT | GPT + CLI | Gemini | Gemini + CLI |
|---|---|---:|---:|---:|---:|---:|---:|
| Issue tracker | ~700 lines | $0.71 | $0.51 | $0.41 | $0.60 | $0.78 | $0.75 |
| Project board | ~1,000 lines | $0.99 | $0.75 | $0.46 | $0.69 | $1.58 | $0.86 |
| Notes synced over HTTP | ~300 lines | $0.53 | $0.41 | $0.33 | $0.63 | $0.74 | $0.59 |
| Change to a 990-line app | 3 requests | $0.38 | $0.26 | $0.24 | $0.34 | $0.33 | $0.29 |

- **All 24 programs meet all of their criteria.** The 12 written from the spec alone never met a compiler.
- **The CLI makes it cheaper for two of the three.** Claude and Gemini read the skill and the parts they need instead of most of the spec. GPT spends more, because it runs checks and scenarios again and again.
- **A change to a large program stays small.** Changing the 990-line app took 52 to 67 added lines and 4 to 11 removed.

Each cell is one run. The criteria check the main behavior a task asks for, not all of it. The models, the protocol and what is not scored are in [`learning-cost/summary.md`](https://github.com/kumikijs/Kumiki/blob/main/packages/benchmarks/learning-cost/summary.md).
