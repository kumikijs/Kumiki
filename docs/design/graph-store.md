# The Graph Store — a program as a CRDT graph

> Status: **not implemented**. This is the design the AI-editing chapter of the spec first described. No verb, option or file on this page exists in the CLI, the MCP server or the runtime, and none is scheduled. A program is its `.kumiki` text, and [AI Editing](../spec/ai-edit.md) says how it is edited today.

## 1. The idea

A program lives in a **content-addressable CRDT graph** instead of files. The graph holds the program's definitions, each addressed by the hash of its own body. Text is a projection: `kumiki view` renders the definitions an agent asked for, and the agent answers with an op, which `kumiki op apply` folds into the graph.

What this would buy over files:

- Agents that work at the same time never meet a merge conflict in a file
- A definition keeps its identity through a rename, since no name is part of its address

## 2. The store and its projections

In the graph, a reference such as `users` is recorded as `slot:hash:9ab3c1...`. The name is a label, which the projection puts back when it renders the text.

A projection takes a selector rather than one name, so one call can render a whole layer: `kumiki view 'slot.*'`.

Beside the ops the CLI has (`add`, `replace`, `edit`, `rename`, `remove`), two change a reference without touching a body:

| op | Meaning |
|---|---|
| `link` | add a reference |
| `unlink` | remove a reference |

## 3. Convergence

The graph is an **Add-Wins LWW-Map**: the last write wins, and an add takes priority over a remove. Every copy that has seen the same ops holds the same graph, in whatever order they came.

| Ops that cross | What stands |
|---|---|
| two adds of one name | the one whose `op-id` sorts first |
| an add and a remove | the add, since keeping a definition is better than leaving a reference to nothing |
| two replaces | the one with the later `ts` |
| a rename and a remove | the rename |

## 4. Integrity at the transaction boundary

Convergence is about the form of the graph, not its meaning. When one agent removes `slot.draft` while another adds a tile that reads it, both ops are sound where they were made, and the graph they converge to has a reference to nothing. So the store checks references a second time, where the ops meet:

```text
transaction begin
  apply op_A (remove slot.draft)
  apply op_B (add tile.NewForm with ref to draft)
check refs
  -> dangling: tile.NewForm -> slot.draft
resolve:
  policy=strict: roll back both ops, mark them as a conflict
  policy=heal:   add slot.draft back with its default value, log the conflict
  policy=warn:   apply both, mark a warning, notify
transaction commit
```

The policy is a setting of the project, `kumiki config conflict-policy <strict|heal|warn>`, and `strict` is the default. An agent that means to leave a reference to nothing for a while says so where it makes the op, with `kumiki remove --force`.

## 5. Agents at the same time

- Each agent works on a **snapshot of the graph** and produces a bundle of ops
- The bundles are pushed to the master graph, which takes no lock and converges
- An agent whose ops are rejected for a reference pulls the master and makes them again

## 6. The graph as files

For Git and editors, the graph is projected as a program directory with one definition in each file, and a hidden directory holds the graph itself:

```text
project.kumiki/
├── types/
│   └── TodoId.kumiki
├── slots/
│   └── todos.kumiki
├── reducers/
│   └── add.kumiki
├── tiles/
│   └── App.kumiki
└── .kumiki/
    ├── store.crdt        ← the graph (binary)
    ├── op-log.jsonl
    └── episode-log.jsonl
```

`kumiki sync` keeps the two in step: an edited file becomes ops on the graph, and a change of the graph is written to the files.

## 7. What the toolchain does instead

| In this design | Today |
|---|---|
| the graph is the source, and text is a projection of it | the text is the source ([§9.1](../spec/ai-edit.md#_9-1-overview)) |
| ops converge, whichever order they come in | the writes to one program take turns ([§9.2.2](../spec/ai-edit.md#_9-2-2-write-commands)) |
| a second reference check, where ops meet, and a conflict policy | one check, on the program as it is when the op is written; an op that is no longer sound is refused ([§9.4](../spec/ai-edit.md#_9-4-enforcing-referential-integrity)) |
| a hash is where a definition is found | a hash is computed from the text, and an op logs the ones its body depended on ([§9.5](../spec/ai-edit.md#_9-5-hash-computation-and-reference-resolution)) |
| copies of a graph merge | copies of a program are merged by Git, as text |
