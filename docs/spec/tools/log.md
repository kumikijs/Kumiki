# 9.4 The Edit Log and Locks {#log}

The [edits](./editing.md) of a program are recorded, and can be undone. When several agents edit one program at the same time, the edits are made one after another.

## 9.4.1 The Edit Log {#format}

Each edit is appended to a file next to the program, as one line of JSON. Its name is that of the program with `.kumiki-ops.jsonl`: `app.kumiki.kumiki-ops.jsonl`.

```json
{
  "op": "replace",
  "layer": "slot",
  "name": "todos",
  "body": "List(Todo) = []",
  "prev": "slot todos : List(Text) = []",
  "author": "agent-1",
  "ts": 1798854999664,
  "op-id": "op_01MBA1SZKGRZYZN00B57WC41G0",
  "parent-ops": ["op_01MBA1SKZD9NVZQPRME0Y0RAQA"],
  "depends-on": ["type:Todo@h:f752ef1b761f75af"]
}
```

| Field | Edits that have it | Value |
|---|---|---|
| `op` | all | `"add"`, `"replace"`, `"edit"`, `"rename"` or `"remove"` |
| `layer`, `name` | all | The definition |
| `body` | `add` `replace` `edit` | The new body |
| `text` | `add` `replace` `edit` | The text written, when it is not the body after the name, such as one with a comment above it |
| `breaks` | `add` | How many line breaks were written before and after the definition |
| `created` | `add` in a [program of several files](../language/program.md#files) | `true` when the edit created the file |
| `patch` | `edit` | The [change](./editing.md#edit) |
| `newName` | `rename` | The new name |
| `cascade` | `remove` | Whether `--cascade` was given |
| `removed` | `remove` of several definitions | Their qualified names |
| `bodies` | `remove` | The text and the place of each definition removed |
| `prev` | `replace` `edit` | The text that the new one took the place of |
| `with` | `add` of several definitions, made by [`patch revert`](#revert) | The definitions after the first |
| `file` | `add` in a [program of several files](../language/program.md#files) | The file it was added to |
| `reverts` | an edit made by [`patch revert`](#revert) | The `op-id` of the edit undone |
| `author` | all | [The agent](#agent) that made the edit |
| `ts` | all | The time, in milliseconds since 1970 |
| `op-id` | all | The id of the edit |
| `parent-ops` | all | The `op-id` of the edit before |
| `depends-on` | all | The definitions that the body refers to, with their [`--hash`](./editing.md#read) at that time |

An edit for [`patch apply`](./editing.md#patch) is written in the same form. The fields from `author` on may be left out.

### The Agent of an Edit {#agent}

The agent of an edit is the first one of these that is given.

1. The option `--author <agent-id>` of a command that writes, or the argument `author` of a [tool](./mcp.md) that writes
2. The environment variable `KUMIKI_AUTHOR`. For a tool, it is that of the server
3. `agent:local`

```sh
kumiki replace app.kumiki slot.count 'Int = 1' --author agent-1
```

Agents that edit one program at the same time each give a name of their own. Without one, they are all `agent:local`, and a [reservation](#lock) cannot tell them apart.

## 9.4.2 Undoing {#revert}

`patch revert` undoes the edits of the given ids.

```sh
kumiki patch revert app.kumiki op_01MBA1SZKGRZYZN00B57WC41G0
```

- When nothing was edited since, the file is as it was before the edit, with its comments and empty lines. Undoing the edit that began a program leaves an empty file.
- It finds the definition even when it was renamed later.
- Undoing a `replace` or an `edit` brings back the text before it, so later edits of the same definition are undone too. The log still has their text.
- Several ids are undone as one. When one of them is refused, none is undone.
- It is [checked](./editing.md#validation) as any other edit, and recorded in the log. Undoing it again brings the edit back.

## 9.4.3 Edits at the Same Time {#concurrency}

An edit waits while another one of the same program is running, for up to 30 seconds. The environment variable `KUMIKI_WRITE_LOCK_WAIT_MS` changes this time. When the time has passed, the edit is refused.

Each edit is [checked](./editing.md#validation) against the program as the one before left it. When the definition was removed in the meantime, or the text to change is no longer there, it is refused. Read the definition again and make a new edit.

## 9.4.4 `lock` {#lock}

`lock` reserves definitions for an agent. Edits of them by any other agent are refused.

```sh
kumiki lock app.kumiki agent-1 'slot.todo*,reducer.todo-*'
kumiki unlock app.kumiki agent-1
```

- The last argument is a list of qualified names separated by commas. `*` stands for any letters.
- The agent is the one that [edits name](#agent).
- An edit is refused when any definition that it changes is reserved for another agent, including those that `rename` and `remove --cascade` change.

```
$ kumiki rename app.kumiki slot.todos items --author agent-2
Error: lock violation: slot.todos is locked by agent-1 (pattern "slot.todo*"). Ask agent-1 to unlock it, or edit another definition.
```

- A reservation is refused when a name could match that of another agent.
- `unlock` releases every reservation of the agent.

The reservations are kept in a file next to the program: `app.kumiki.kumiki-locks.json`.
