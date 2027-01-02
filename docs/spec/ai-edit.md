# AI Editing API, Edit ops, and Referential Integrity

A Kumiki program is text: a `.kumiki` file, or a directory of them ([§9.10](#_9-10-filesystem-compatibility-layer)). An AI agent changes it one definition at a time, with **structured editing operations (ops)**, instead of rewriting the text of the file.

This provides:

- An op names the definition it changes, so it holds whatever else in the file has moved
- The impact scope of an edit can be computed statically
- References don't break on rename: the op rewrites each of them, and the hash is invariant
- An op that would add an error is not written, and an **automatic repair loop** can be run on the errors there are

## 9.1 Overview

An edit travels a loop with three stops:

1. **The program** — a set of definitions, each with a qualified name, `<layer>.<name>`.
2. **The view** — the text of the definitions the agent asked for, which `kumiki view` prints. `kumiki list` says which definitions there are, and `kumiki refs` which of them name one.
3. **The op** — what the agent writes back: `add`, `replace`, `edit`, `rename` or `remove`. The program it would leave is checked before it is written, and the op is recorded in a log beside the program.

So the AI reads a cross-section of the program and answers with an op, never with a text diff.

An earlier design kept the program in a content-addressable CRDT graph, of which the text was a projection. None of it is implemented; [The Graph Store](../design/graph-store.md) keeps it as a design note.

---

## 9.2 The kumiki CLI

Every verb, with its arguments in the order they are given. One in `<…>` is needed and one in `[…]` may be left out; `...` after a name takes several. The `<file>` is the program: a `.kumiki` file, or a program's directory ([§9.10](#_9-10-filesystem-compatibility-layer)). Every verb also takes `--help`, and `kumiki --version` is in [§9.2.6](#_9-2-6-skills-diagnostics-and-the-spec).

<!-- verbs:start -->

| verb | Arguments | Options | What it does |
|---|---|---|---|
| `build` | `<file> <outdir>` | `--module`, `--minify`, `--bundle`, `--base <path>` | writes the app the program compiles to ([Runtime](./runtime.md)) |
| `list` | `<file> [layer]` | — | lists the definitions (§9.2.1) |
| `view` | `<file> <qname>` | `--with-deps`, `--hash`, `--history` | prints a definition (§9.2.1) |
| `refs` | `<file> <qname>` | — | lists the definitions that reference one (§9.2.1) |
| `check` | `<file>` | `--json`, `--types`, `--refs`, `--effects`, `--strict-a11y`, `--strict-icons`, `--strict-selector-id` | reports the program's diagnostics (§9.2.3) |
| `smoke` | `<file>` | `--diagnostics-as-issues` | mounts the app without a browser and interacts with it ([Testing §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)) |
| `dev` | `<file>` | `--port <n>`, `--base <path>`, `--episode-log <path>`, `--strict-a11y` | serves the app, and reloads it as the program changes ([Runtime §10.7](./runtime.md#_10-7-development-server)) |
| `test` | `<file> [filter]` | `--coverage`, `--watch` | runs the program's `test` definitions ([Testing §8.7](./testing.md#_8-7-the-runner)) |
| `run` | `<file> <scenario>` | `--episode-log <path>` | drives the app through a scenario ([Testing §8.10](./testing.md#_8-10-the-three-layers-of-tooling-verification)) |
| `replay` | `<file> [episode-id]` | `--from-log <path>`, `--mock <spec>`, `--until-step <n>` | runs recorded episodes again; `--from-log` is needed ([Runtime §10.5.3](./runtime.md#_10-5-3-replay)) |
| `add` | `<file> <layer> <name> [body...]` | `--body-file <path>`, `--file <path>` | adds a definition (§9.2.2) |
| `replace` | `<file> <qname> [body...]` | `--body-file <path>` | replaces a definition's body (§9.2.2) |
| `remove` | `<file> <qname...>` | `--cascade` | removes definitions as one op ([§9.4.1](#_9-4-1-pre-check-at-op-issuance)) |
| `rename` | `<file> <qname> <new-name>` | — | renames a definition and its references (§9.2.2) |
| `edit` | `<file> <qname> [patch-json]` | `--patch-file <path>` | changes part of a definition's text (§9.2.2) |
| `patch apply` | `<file> <ops-file>` | — | applies several ops as one write (§9.2.2) |
| `patch revert` | `<file> <op-id...>` | — | undoes a logged op (§9.2.2) |
| `lock` | `<file> <agent-id> <pattern>` | — | reserves definitions for an agent ([§9.8.3](#_9-8-3-task-boundaries)) |
| `unlock` | `<file> <agent-id>` | — | releases an agent's locks ([§9.8.3](#_9-8-3-task-boundaries)) |
| `fix` | `<file> [code]` | `--apply`, `--auto-patch <test-name>` | proposes or writes repairs (§9.2.4) |
| `skills list` | — | — | lists the skills (§9.2.6) |
| `skills get` | `<name>` | — | prints one (§9.2.6) |
| `explain` | `<code>` | — | prints a diagnostic's entry in the error catalog (§9.2.6) |
| `spec` | `[doc]` | — | lists the spec documents, or prints one (§9.2.6) |

<!-- verbs:end -->

### 9.2.1 Read Commands

```bash
kumiki list app.kumiki                          # every definition: its layer, its name, its lines
kumiki list app.kumiki slot                     # the definitions of one layer
kumiki view app.kumiki slot.todos               # a definition's text
kumiki view app.kumiki reducer.add --with-deps  # the definitions it depends on, and it
kumiki view app.kumiki slot.todos --hash        # its content-hash (§9.5.1)
kumiki view app.kumiki slot.todos --history     # the ops made on it (§9.5.3)
kumiki refs app.kumiki slot.todos               # the definitions that reference it
```

A definition's text runs from its first token to its last, however the lines around it are laid out. Two definitions can share a line, and a line inside a string literal belongs to the string even when it starts with `#`. `kumiki view` prints that text, with `\n` line breaks, and `kumiki list` gives the lines it starts and ends on. For the line `fn helper(x: Int) -> Int = x + 1   slot c : Int = 2`, `kumiki view app.kumiki fn.helper` prints `fn helper(x: Int) -> Int = x + 1`, and `kumiki list` gives that one line for both definitions. A comment after the last token, on its line, is outside the text, as are comment lines before its first token or after its last; a comment line between its tokens is part of it.

A referrer is a definition that names this one at a position where the checker or the lowering reads the name as this definition, and the qualifier of a type-member call is such a position: `ItemId.fresh()`, `ItemId.parse(t)` and `ItemId.show(v)` name the type `ItemId` ([Standard Library §2.4.1](./stdlib.md#_2-4-1-id-generation), [§2.4.3](./stdlib.md#_2-4-3-type-conversion)). So is the argument of `Decoder.Json(T)`, which the lowering decodes by: in `Decoder.Json(Map(ItemId, Item))`, `ItemId` and `Item` are references. A reducer that mints ids with `ItemId.fresh()` is a referrer of `type.ItemId`, and `rename` rewrites the qualifier with the other references. On `Decoder`, `EffectId`, `Duration` and `Bytes`, only `parse` / `show` given an argument is a type-member call, and it names a built-in type rather than one of the program's — `Decoder` and `Duration` are reserved ([E0231](./errors.md#e0231-reserved-type-name)), and `EffectId` and `Bytes` are primitives; the namespace's built-in calls (`Decoder.Text`, `Duration.ms(5)`, `EffectId.none`) name no type, and `Decoder.fresh()` is E0116 ([E0117](./errors.md#e0117-undef-type)).

### 9.2.2 Write Commands

```bash
kumiki add app.kumiki slot step 'Int = 1'               # add a definition
kumiki add app.kumiki reducer inc --body-file inc.txt   # its body from a file ('-' = stdin), whitespace kept
kumiki add app.kumiki slot step 'Int = 1' --file count/slots.kumiki   # the file it goes to, in a program of several (§9.10)
kumiki replace app.kumiki slot.step 'Int = 2'           # replace a definition's body
kumiki replace app.kumiki reducer.inc --body-file inc.txt
kumiki edit app.kumiki slot.step '{"find": "2", "replace": "3"}'   # change part of a definition's text
kumiki edit app.kumiki reducer.inc --patch-file patch.json         # the patch from a file ('-' = stdin)
kumiki rename app.kumiki slot.step stride               # rename a definition and its references
kumiki remove app.kumiki slot.stride reducer.inc        # remove, several as one op (fails if another definition references one)
kumiki patch apply app.kumiki ops.jsonl                 # apply several ops as one write (one JSON op on each line)
kumiki patch revert app.kumiki op_01MAYYWQ9JZ9QBQSJTYQP8PSFA   # undo the op with that id, or several as one write
```

Multi-line bodies (a reducer's `do=` block, a fn's multi-line RHS, etc.) must go through `--body-file` — the positional form is joined with single spaces so whitespace-significant content (newlines, tab runs) is lost. `-` reads stdin to its end, however late or slowly it is written, so the body can come from another command; with a terminal as stdin the verb says to pipe data in and exits `2`. Passing `--body-file` alongside a positional body is rejected as a mutually-exclusive conflict.

The `<layer>` of `add` is one of the labels `kumiki list` takes: `type`, `slot`, `effect`, `reducer`, `tile`, `fn`, `app`, `theme`, `motion`, `test`. For any other word, `kumiki add` exits `2` before it reads the file. `<name>` is one identifier, and `add` rejects anything else. The body is the definition without `<layer> <name>` and the separator after it: `Int = 0` for `slot count : Int = 0`, `heading("Hi")` for `tile Greeting = heading("Hi")`. A tile's clauses (`in=`, `error-boundary=`, `scroll-restoration=`, `sub-routes=`) and a type's parameters and `tag=` sit between the name and the `=`, so a body with them starts with them and includes the `=`. `in=Text = heading($1)` writes `tile Greet in=Text = heading($1)`, `(T) = {v: T}` writes `type Box(T) = {v: T}`, and `tag="type" = Text({v: Text}) | Rule` writes `type Block tag="type" = Text({v: Text}) | Rule`. A `replace` body that does not start with clauses or parameters keeps the ones the definition has: on `tile Greeting error-boundary=Oops = …`, the body `heading("Hello")` writes `tile Greeting error-boundary=Oops = heading("Hello")`. To change them, the body states the ones to keep. To drop them all, it starts at the `=`. After its `replaced` line, `replace` prints one line for each clause or parameter the definition no longer has, `  dropped error-boundary` or `  dropped parameter T`, so a write that passes validation does not lose one unnoticed.

The patch of an `edit` has one of two shapes. `{"find": "a", "replace": "b"}` replaces the first `a` in the definition. `{"body:2": "replace 'a' -> 'b'"}` replaces the first `a` on the definition's second line, counted from the line it starts on, and may name several lines, each with a key of its own. When the text to replace is not there, for example because the definition has changed since the agent read it, the op is refused, and the message names the text and, in the second shape, the line.

`rename` rewrites the definition's own name and every reference to it. Two props name a definition in a string literal, and that name is a reference too: a tile's `motion: "Spin"` ([§4.9.1](./style.md#_4-9-1-the-motion-definition)) and a link's `prefetch: "loadTodo"` ([§3.8](./routing.md#_3-8-prefetch)). There the text between the quotes is rewritten and the quotes stay, so `kumiki rename app.kumiki motion.Spin Whirl` turns `{motion: "Spin"}` into `{motion: "Whirl"}`. A word in a comment, or in any other string literal, that merely shares the name is left alone.

A rename that would change what a name reads is refused, and nothing is written. That is a reference it rewrites where the new name already reads something else (where a tile is expected, a program tile or a builtin tile's call; anywhere, a binding in scope), and a name already spelled the new name that would come to read the renamed definition. On this file,

```kumiki
slot total : Int = 2
slot c : Bool = true
tile leaf = text("t")
tile App = column(when(c, total))
```

`kumiki rename app.kumiki slot.total leaf` exits `1` with `Cannot rename slot.total to leaf: tile.App reads it at 4:27, where leaf would read tile.leaf instead`, and `kumiki rename app.kumiki tile.leaf total` exits `1` with `Cannot rename tile.leaf to total: tile.App names total at 4:27, where it reads slot.total and would read tile.total instead`. The position is the line and column of the name in the file as it is, before the rename.

Every other write op is held to the same rule for the definitions whose text it leaves as it was: `add`, `replace`, `edit`, `patch apply` and `patch revert` are rejected, and nothing is written, when a name in one of them would read something else. A built-in function counts as what a call reads, and so does a standard type a program may declare its own of ([E0231](./errors.md#e0231-reserved-type-name)) as what a type name reads. A program may declare `fn random`, and its calls of `random` then reach that `fn` ([Language §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)), so on a file whose `reducer.go` calls the built-in, `kumiki add app.kumiki fn random '() -> Float = 0.5'` exits `1` with `add rejected: reducer.go names random at 2:40, where it reads the builtin random and would read fn.random instead`. The same `add` is written when no definition calls `random`. The rule holds in the other direction too: on a file that declares `fn random`, an `edit` that respells it `fn dice` would leave the calls of `random` to the built-in, and is rejected. A name that reads nothing before or after the write is not held to anything, and neither is one in a definition the write ends an error of: adding what such a definition needs is how it is repaired.

`replace`, `edit`, `remove` and `rename` work on a definition's text as `kumiki view` prints it (§9.2.1), from its first token to its last. `replace` and `edit` write over that text, so another definition on the same line and a comment after the last token stay as they are, and an `edit` looks for its `find` text, and counts the lines its `body:<n>` keys name, in that text alone. A `replace` or an `edit` whose new text would change any other definition is rejected, and nothing is written: on the line `slot c : Int = 2   fn helper(x: Int) -> Int = x + 1`, the body `Int = 3 # was 2` would put `fn helper` inside its comment, so `kumiki replace app.kumiki slot.c 'Int = 3 # was 2'` exits `1` with `replace rejected: writing slot.c would change fn.helper too`. A definition the new text brings in is added, not changed, so a body can still go on to define one (§9.8.3). `remove` takes the lines a definition stands on, comments on them included, when no other definition shares them. When one does, it takes the definition's text and the spaces between it and the definition it shares a line with, the one before it when both sides do: on the line `fn helper(x: Int) -> Int = x + 1   slot c : Int = 2`, `remove slot.c` leaves `fn helper(x: Int) -> Int = x + 1` and `remove fn.helper` leaves `slot c : Int = 2`, and on the line `slot a : Int = 0   slot b : Int = 1   slot c : Int = 2`, `remove slot.b` leaves `slot a : Int = 0   slot c : Int = 2`. `rename` finds the definition's own name as the token after its keyword, on whichever line that is.

A write op is validated by re-parsing and re-typechecking the program it would leave, and is **refused for a `severity: "error"` diagnostic it adds**. Nothing is written then. An error that was in the program before does not refuse the op, whatever definition it is in, so a program with two errors is repaired one definition at a time. The op's answer lists the ones it leaves. An error is the same one before and after when its code and the definition it is in are the same and it is at the same place of a line the op left as it was, or else its message is the same, wherever the text has moved to; after a `rename`, with the new name in place of the old. What a message quotes of another definition, such as the name it suggests, may therefore change. An error reported for a whole definition, at its first word, is told by its message alone. So an op that ends an error in one definition and causes one like it in another is refused. What `check` reports only because of an undefined name follows from that name's error and is not listed beside it.

A refusal lists each error the op would add, and then the ones that were already there, each with its code, its line and column in the text the op would have written, and its definition. With `slot b : Int = "y"` already in the program:

```text
replace rejected: Validation failed: it would add 1 error; nothing was written (each at its place in the text it would have written)
  new: E0103 at 3:38 in tile.App: Reference to undefined name "nope"
  already there: E0201 at 2:16 in slot.b: Expected Int but got Text
```

A program is built one definition at a time, so it is app-less until the `app` lands; **`E0003 missing-app` neither refuses a write op nor is listed by one**. Whether the program is a complete application is what `kumiki check` reports, not what a program in the middle of being edited must already satisfy.

`patch apply` is one write of several ops, for a change no single op can make: a slot's type and the reducer that writes it have to change together. The ops file holds one op on each line, in the form the op log records ([§9.3](#_9-3-the-form-of-an-op)); `op`, `layer`, `name` and what that op needs are enough. Each op works on the program as the ones before it leave it. The program between two of them has to parse, and may have any other error: **validation runs once, after the last op**, by the rule above, against the program before the first. Either all of them are written, each logged under an `op-id` of its own, or none is. This bundle applies on a program where neither of its ops would alone:

```jsonl
{"op": "replace", "layer": "slot", "name": "n", "body": "Bool = false"}
{"op": "replace", "layer": "reducer", "name": "inc", "body": "on=ui.click(B) do= n := not n"}
```

A refused bundle names the ops at fault. An op that cannot be made, because its definition is not there or its text does not parse, is named by its place: `patch apply rejected: op 2 (replace slot.missing): Definition "slot.missing" not found`. The rule on what a name reads holds for each op, against the program as the ones before it leave it, and for the names the bundle found there: a name an op of the bundle writes reads what the last op leaves for it, and a definition a later op writes is that op's to settle. That refusal names the op too, with the place the name has before it: `patch apply rejected: op 2 (add fn.random): reducer.go names random at 2:40, …`. An error the ops leave is followed by the op since which it is there and, when it is another one, the op that last wrote the definition it is in: `new: E0201 at 2:37 in reducer.inc: … [op 1 (replace slot.n)]`.

An op may also leave a reference to a definition it removes: `remove slot.n` comes before the `replace` of the reducer that reads it as well as after it. What no op of the bundle rewrites is then an error the bundle adds, with that `remove` named as its op.

`patch revert` with several ids undoes those ops as one write too, held to the same rules. A bundle whose ops need each other is undone that way: with one id, the program between two reverts is the one the bundle was for not having to write. The order of the ids does not matter, since the op logged last is undone first. Each revert is an op of its own in the log, and either all of them are written or none is. A refusal names a revert by the op it undoes: `new: E0201 at 2:37 in reducer.inc: … [revert of op_…]`.

A write op changes the definitions it touches and leaves the rest of the file as it was, line breaks included. A line it does not write keeps its own line break (`\n` or `\r\n`, [§1.2](./language.md#_1-2-lexical)); only removing the lines at the very end of a file takes the line break before them too. Every line break it writes — between the lines of a body, around a definition it adds — is the file's: the first one in the file, or `\n` when the file has none. A line break inside the body or patch it is given is written the same way, so a body file saved with CRLF does not bring CRLF into an LF file. On a file saved with CRLF, a `rename` therefore changes the renamed name and its references and no line end, and an `add` appends CRLF lines. `patch apply` writes through the same verbs, and `patch revert` writes line breaks the same way.

Each op that `patch revert` undoes records in the op log what it takes to undo it (§9.3.2). A `replace` or an `edit` records the definition's text before the op, and a `remove` the text of every definition it deletes and where that stood. `patch revert` writes that text back where it stood, spacing and comments included, so reverting the latest of these ops leaves the file as it was before it, whether or not an op created the definitions it touched. That includes the comments and blank lines a `replace` body or an `edit` patch ends with, which the op writes after the definition's last token: the revert takes them out again. The one exception is a removed definition that shared a line with another, which goes back on a line of its own (§9.4.1). Only the line breaks it writes are the file's, as above.

Write ops on one file are **serialized**. `add`, `replace`, `edit`, `rename`, `remove`, `patch apply`, `patch revert`, `lock` and `unlock` each hold the file's write lock — a sibling `<file>.kumiki-write.lock`, not to be confused with the ownership lock `<file>.kumiki-locks.json` of §9.8.3 — for the whole read → validate → write → log sequence; `patch apply` and `patch revert` hold it once across the ops they are made of. The composed source is validated *before* it is written, and the file is replaced by a renamed sibling rather than written in place, so another reader never sees a half-written file and a rejected op never overwrites anything. (Being replaced, a symlink at the file's path is replaced rather than followed, and the file does not keep its own permissions.) If the op cannot then be appended to the op log, the file is put back and the op is rejected. If what the append wrote cannot be cut off the log either, the op fails instead of being rejected, and the message says that the log's last line may hold part of it. Otherwise every op in the op log is reflected in the file, and every op that reported success is in both. `kumiki fix --apply` and `fix --auto-patch --apply` also write by rename. They take the write lock for the write alone, not while they plan and gate a repair: under it they read the file again, and if it is no longer the source the repair was planned on, they write nothing and exit `1`, saying that the file changed since the repair was planned. A repair therefore never overwrites an op that landed meanwhile; it is run again instead.

A writer that finds the lock held waits for it: 30 s by default, or `KUMIKI_WRITE_LOCK_WAIT_MS` milliseconds. The wait is per writer, so with several queued the last one waits for every writer ahead of it. If the lock is not released in time, the op is rejected: exit `1`, nothing written, nothing logged, and the message names the holder's pid and host (and its thread, when that is a worker thread) and the lock file. The MCP tools wait the same way, and the server answers no other request while one of them waits. A lock is taken over instead of waited on when its holder is known to be gone: it names a process on this host that has exited; it names the writer's own thread, which holds nothing, so the lock was left by one of its own releases that failed; or it names no holder (empty, not JSON, a pid that is not a positive integer, or a thread id that is not a non-negative integer) and is more than 2 s old. A writer that is still running does not leave such a lock: it fills the lock in under a name of its own in the same directory, `.kumiki-write-<token>.tmp`, and links it into place, so the lock names its holder from the moment it exists. On a filesystem without hard links the lock is created empty and then filled in, and a writer that took 2 s or longer over that does not count the lock as taken, since another writer may have taken it over. It tries again until its wait is over. The lock records the writing thread as well as the process, because the worker threads of one process share its pid: a lock naming another thread of a running process is waited on like any live writer's. Whether a thread is still running cannot be checked from another thread, so a lock left by a worker thread that ended mid-write (one that was terminated, say) is waited on until its process exits; if that thread is not writing the file, delete the lock file. A lock that records no thread names the process's main thread. A lock naming a process on another host — another container, or Windows and WSL on a shared drive — is never taken over, because whether that process is still running cannot be checked; if it is not, delete the lock file.

The op log `<file>.kumiki-ops.jsonl` holds one op per line, and each line ends in a newline. Every write op reads it for its `parent-ops` before it appends its own line, and `view --history` and `patch revert` read it too. A last line that has no newline after it and is not valid JSON — the remains of an append that was cut short — is a torn last line: it is skipped, and the next op logged is written in its place. A verb that skips it says so once, naming the log and the line, and its output is otherwise what it is for a log with nothing to skip, but for a failed append, whose message says the skipped line was cut off (below). The CLI says so on stderr, before anything else the verb prints there: `warning: <log>:<line>: skipped the last line, which is not valid JSON and has no newline after it; the next op logged replaces it`. An MCP client does not see the server's stderr, so `kumiki_history` and the edit tools say so in their result, whether the tool then succeeds or fails: their answer, or the `{error: {kind, message}}` envelope, is followed by a second text item, `warnings:` and a JSON list, `[{"kind": "malformed-jsonl", "message": "<log>:<line>: skipped the last line, …"}]`, whose message is the CLI's warning without its `warning: ` prefix. A write op cuts it off before it appends its own line, so if the append fails, the log is left with its complete entries and the message says the skipped line was cut off. A log that is not there is an empty log; one that cannot be read (a directory at its path, say) fails every verb that reads it, with an error that names the log. Any other line that is not an op (not JSON, not an object, or with a field of the wrong shape, §9.3.2) fails every verb that reads the log, with an error that names the log and the line: a write op is rejected and the file put back, and `view --history` and `patch revert` exit `1`.

### 9.2.3 Validation Commands

```bash
kumiki check app.kumiki                        # types, references, effects, everything
kumiki check app.kumiki --types                # types only
kumiki check app.kumiki --refs                 # referential integrity only
kumiki check app.kumiki --effects              # capability/policy consistency only
kumiki check app.kumiki --strict-a11y          # everything, and the accessibility conventions
kumiki check app.kumiki --strict-icons         # everything, and icon names no icon set has
kumiki check app.kumiki --strict-selector-id   # everything, and ui.<event>(Tile#id) no id can match
kumiki check app.kumiki --json                 # the diagnostics as JSON, for a program to read
```

The three narrowing flags select along one axis: what kind of mistake a diagnostic describes. They name what to keep, so they compose — `--types --refs` reports both bands rather than one of them. Structure (`E00xx`), opt-in checks and testing-DSL invariants (`E07xx`), and runtime hazards (`E08xx`) are not on that axis — no flag selects them, so **every narrowing reports them anyway**. A flag can decide which kind of mistake you want to hear about; it cannot make a program with no entry point look sound.

`--json` prints the diagnostics the other flags leave as one JSON array on stdout, `[]` when there is none, and nothing else there. [§9.6](#_9-6-error-codes-and-automatic-repair) gives its shape. The exit code is the one the same command has without it. A program that does not parse is one diagnostic, [E0000](./errors.md#e0000-parse-error). When nothing could be checked, because there is no program at the path or the project's `kumiki.caps.json` cannot be read, stdout stays empty, stderr says why, and the exit code is `1`: an empty stdout never means "no errors".

### 9.2.4 Fix Assistance

```bash
kumiki fix app.kumiki                                # each diagnostic, with its repair where it has one
kumiki fix app.kumiki E0103                          # the diagnostics of one code, and the way to repair a warning
kumiki fix app.kumiki --apply                        # write the repairs
kumiki fix app.kumiki --auto-patch addsOne           # the edit that makes the failing test `addsOne` pass
kumiki fix app.kumiki --auto-patch addsOne --apply   # write it
```

[Auto-patch Coverage](./errors.md#auto-patch-coverage) says which codes have a repair, and [Testing §8.7.2](./testing.md#_8-7-2-fixing-from-a-failing-test) what a failing test can be repaired from. Without `--apply`, `fix` writes nothing.

### 9.2.5 Exit Codes

Every verb reports through its exit code, because that is the only part of the output a shell reads. `kumiki fix app.kumiki --apply && kumiki build app.kumiki dist` has to stop when the file is still broken, and `kumiki test app.kumiki 'checkout-*'` has to fail when the name it was given matches nothing.

| code | meaning |
|---|---|
| `0` | the verb did what it was asked |
| `1` | the verb ran and the operation failed |
| `2` | the arguments are the wrong shape |

`2` is decided before the `.kumiki` file is read — a missing positional, an unknown option, a positional outside its allowed set. It therefore never means "we looked at your program"; whatever `2` reports, the program was not examined.

Per verb, `1` means:

| verb | exits `1` when |
|---|---|
| every verb that takes a `.kumiki` file | there is no program at that path: nothing is there, or a directory whose name does not end in `.kumiki` is ([§9.10](#_9-10-filesystem-compatibility-layer)). Once its arguments have the right shape, a verb looks for the file before it reads or writes anything other than the files its arguments name, so nothing is written beside a file that is not there (`lock` and `unlock` write no lock file), and the message names the path, resolved against the working directory: `File "/abs/app.kumiki" not found`, or `"/abs/src" is a directory, and only one whose name ends in ".kumiki" is a program` |
| `check` | a diagnostic of severity `error` survives the narrowing flags. Warnings do not change the code (`ok (1 warning)` is `0`) |
| `build` | the program does not compile, or the output cannot be written |
| `smoke` | the app fails to mount, or an interaction throws |
| `run` | the scenario document is unreadable / not a scenario, or a step fails |
| `test` | a test fails, **or** a filter was given and matched no test. No filter and no tests is `0`; `--watch` runs until interrupted and so reports nothing |
| `fix` | the file is not in the state that was asked for when the process ends: errors remain, or — with `--auto-patch <test>` — the named test does not pass. A dry run repairs nothing, so it is `1` for any file that is not already in that state |
| `view` / `refs` | the file does not parse, or the qualified name is not defined in it. `view --history` requires only the file, and exits `0` on one that does not parse: a definition that was removed still has a history, and that is when it is asked for. It also exits `1` when the op log holds a line that is not an op, other than a torn last line (§9.2.2) |
| `list` | only for the file: there is none at that path, or it does not parse. A filter that names no kind of definition is a positional outside its allowed set, so it is `2`; a real one with nothing under it prints nothing and exits `0` |
| `skills` / `explain` / `spec` | the directory they read has nothing in it (§9.2.6). A skill, code or document they do not have is a positional outside its allowed set, so it is `2` |
| `add` / `replace` / `remove` / `rename` / `edit` / `patch` | the write was refused, and nothing was written. A file that does not parse rejects every write, before anything is written to it or to its op log, so it is repaired by hand |
| `lock` / `unlock` | another agent holds a pattern overlapping one `lock` asks for, the agent `unlock` names holds no lock to release, or the lock file cannot be read in the shape `lock` writes ([§9.8.3](#_9-8-3-task-boundaries)) |
| `replay` | the log is unreadable, the named episode is not in it, a replayed episode panicked or surfaced an unhandled effect error, or an episode was not replayed because its entry reducer is not in the program, or the log does not name or record it ([§10.5.3](./runtime.md#_10-5-3-replay)) |
| `dev` | the server could not start. Once it is serving it runs until interrupted, and so reports nothing |

A warning never changes an exit code. That is what separates the two tiers: an `error` is a claim the program is wrong, a `warning` is a claim it is suspicious, and only the first one is allowed to stop a pipeline.

The MCP server ([§9.7](#_9-7-mcp-server)) answers the same question with `isError`: a failure that would exit `1` here sets `isError: true` there. The content is unchanged by the flag — a failed check still answers with its diagnostics and a failed scenario with its trace. Only a failure that produced no answer at all (a missing file, a name that resolves to nothing) replaces the content with the envelope `{"error": {"kind", "message"}}`. For a missing file, `message` is the one the verbs print.

### 9.2.6 Skills, Diagnostics and the Spec

```bash
kumiki skills                # list the skills (also `kumiki skills list`)
kumiki skills get author     # how to write a program, and the idioms that trip people up
kumiki skills get debug      # how to read a diagnostic, use fix, and chase an app that misbehaves
kumiki skills get iterate    # how to turn requirements into a scenario and loop until it passes
kumiki skills get embed      # how to put an app into a page another tool builds
kumiki explain E0201         # one diagnostic's entry in the error catalog
kumiki spec                  # list the spec documents, and say where the files are
kumiki spec language         # one spec document, by its file name
kumiki --version             # the version of the CLI, and so of what the verbs above answer with
```

These three verbs are how an agent learns Kumiki from the toolchain it is about to use. Their answers come from the copy of this spec and of the skills that the CLI is built with, so they describe the compiler of the same version rather than whatever an agent remembers, and an installed `kumiki` answers without the repository. `KUMIKI_SPEC_DIR` points them at another copy of the spec; set but empty, it counts as unset.

- **`skills`** — a skill is one Markdown file, named by its file name. Its frontmatter, in the shape of an agent skill, repeats the `name` and gives a `description` of when to read it. `kumiki skills` lists each with its description; `kumiki skills get <name>` prints the file whole.
- **`explain`** — a code is read in either case and names the entry of [errors.md](./errors.md) under its heading: from that heading to the next entry or band, so the entry's own subsections come with it.
- **`spec`** — a document is named by its file name, with or without `.md`. With no document, the verb lists them, each with its size in KB and its title, which is its first heading, and then names the directory the files are in. Most documents are longer than a reader that pays for every line wants to print: the size says which, and the directory is where such a reader searches the files or reads part of one.
- **`--version`** — `kumiki --version`, or `-V`, prints the version of the CLI's package on a line of its own and exits `0`. It is the version of the spec and the skills the three verbs read.

A name none of them has exits `2`, and the message lists what there is — or, for `explain`, says that the code has no entry or is not a code. When the directory a verb reads has nothing in it — the skills, the spec, or the spec's `errors.md` for `explain` — the verb exits `1` and names the directory it looked in, rather than answering as if the name were unknown: that is a mistyped `KUMIKI_SPEC_DIR` or a build without its copies, not a question about the name.

The MCP tools of the same names (§9.7) answer from the same copies. `kumiki_skills_get`, `kumiki_explain` and `kumiki_spec_get` return the text the verb prints; the list tools return one entry per line, without the verb's header. A name none of them has, or docs that are not there, is an `isError` result carrying the verb's message.

## 9.3 The Form of an op

### 9.3.1 op Kinds

| op | Meaning |
|---|---|
| `add` | Add a new definition |
| `replace` | Replace a definition body |
| `edit` | Change part of a definition's text |
| `rename` | Rename a definition and every reference to it (its hash is invariant) |
| `remove` | Remove a definition, or several as one op |

`patch revert` logs the op that undoes another as one of these too.

### 9.3.2 Wire Format

An op as the op log `<file>.kumiki-ops.jsonl` records it, on one line there:

```json
{
  "op": "add",
  "layer": "slot",
  "name": "todos",
  "body": "Map(TodoId, Todo) = {}",
  "author": "agent:claude-1",
  "ts": 1798482845462,
  "op-id": "op_01MAYYWQRPZ0W1M9K6BYN129XE",
  "parent-ops": ["op_01MAYYWQ9JZ9QBQSJTYQP8PSFA"],
  "depends-on": ["type:TodoId@h:4ce558ba68888971", "type:Todo@h:22e063467235bb30"]
}
```

| Field | Meaning |
|---|---|
| `op` | op kind |
| `layer` | target layer |
| `name` | target name |
| `body` | new body (required for add/replace), as [§9.2.2](#_9-2-2-write-commands) describes it. A tile's or a type's always states its clauses or parameters, and starts at its `=` when it has none (`= heading("Hi")`), so `patch apply` writes the definition the op wrote, whatever clauses the definition has gained since |
| `prev` | `replace` and `edit` only: the definition's text before the op, as the file held it from its first token to its last, such as `slot   count  : N    = 0`. `patch revert` writes it back in place of what the op wrote: the definition, and the comments and blank lines after it that the op's body or patch ended with, while the file still holds them as the op wrote them. So clauses and parameters that no logged body has, such as ones written by hand, come back too, and so does what separated the name from the body, such as a comment after the name or a line break. The `replace` that `patch revert` logs records in `prev` all the text it wrote over, what followed the definition included, so reverting the revert puts that back too |
| `author` | the agent that made the op: what the environment variable `KUMIKI_AUTHOR` holds, or `agent:local` |
| `ts` | issue time (UNIX ms) |
| `op-id` | the op's ULID |
| `parent-ops` | the `op-id` of the op logged before this one; empty for the first op of a log |
| `depends-on` | the definitions the body references, each with the hash it had when the op was made |
| `removed` | a `remove` that cascaded or named several definitions only: every definition the op deleted, the requested ones first in the order they were given ([§9.4.1](#_9-4-1-pre-check-at-op-issuance)) |
| `bodies` | `remove` only: every definition the op deleted, the requested one first, as `{layer, name, body, text, after, gap, last}`: the body it had when it was deleted, its text as the remove cut it (the lines it stood on, comments included, or its text from its first token to its last when another definition still shared one of them), the definition it followed in the file (`after`, absent for the first one), how many lines lay between the end of that one, or the start of the file, and its first line (`gap`, 0 when it started on the line that one ended on), and `last: true` when its last line ended the file with no line break after it, also when another definition after it on that line ended the file (absent otherwise). `patch revert` restores these ([§9.4.1](#_9-4-1-pre-check-at-op-issuance)) |
| `with` | `add` only: further definitions `{layer, name, body}` added in the same op — how the revert of a `remove` that took several restores the rest |
| `file` | `add` only, and only of a program in several files ([§9.10](#_9-10-filesystem-compatibility-layer)): the file the definition was written to, as a path from the program's directory. Each entry of `with` and of `bodies` has its own |
| `reverts` | on an op `patch revert` logs only: the `op-id` of the op it undoes. An `add` that undoes a `remove` puts back the definition the `remove` took, not another of its name ([§9.5.3](#_9-5-3-names-at-display-time)). `patch apply` does not carry it over, since the op it logs, and the one named, have ids of their own in the log it writes |

`with` and `bodies` must be arrays of objects whose `layer`, `name` and `body` are strings, `removed` an array of qualified names starting with the op's own definition, `prev` a string on a `replace` or an `edit`, which are the only ops that have one, and `file` a string on an `add` or an entry of `with` or `bodies`. In the op log, `reverts` must be a string. A `bodies` entry with any of `text`, `after`, `gap` and `last` has `text` and `gap`: `text` and `after` are strings, `gap` is a whole number, 0 or more, and `last` is a boolean. An op in a patch file that breaks this is rejected, naming the field, before anything is written. A line in the op log that breaks it is an error naming the field, the log and the line (§9.2.2).

A `prev` that does not start with `<layer> <name>` holds the definition's body, as an earlier version logged it, and `patch revert` writes it back as a `replace` body. `patch revert` of a `replace` or an `edit` logged without `prev` falls back to the last body the log has for the definition. A tile or a type body there that does not state its clauses or parameters keeps the ones the definition has, as in a `replace`. A logged body that is a whole definition, starting with `<layer> <name>`, is refused, naming the definition, and nothing is written.

## 9.4 Enforcing Referential Integrity

A reference to a definition that is not there is never written. Say two agents work on one program:

- A: `kumiki remove app.kumiki slot.draft`
- B: `kumiki add app.kumiki tile NewForm 'input(bind=draft)'`

Either op is sound on the program both agents read, and the two together leave `tile.NewForm` with a reference to nothing. Writes to one program take turns (§9.2.2) and each is checked against the program as it is when its turn comes, so the op that comes second is refused: A's because `tile.NewForm` references `slot.draft`, or B's because `draft` is undefined.

### 9.4.1 Pre-Check at op Issuance

```bash
kumiki remove app.kumiki slot.draft
# Error: Cannot remove slot.draft: 2 references (reducer.clearDraft:4, tile.NewForm:6). Name what refers to it in the same remove, or re-run with --cascade.
```

`--cascade` removes the dependents too, in the same op. The dependents are every definition that references the removed one, directly or transitively, which can include the `app`. A definition that the removed one references stays, unless it is a dependent as well.

Several names are removed as one op, and what is checked is the references from outside them:

```bash
kumiki remove app.kumiki reducer.go tile.B
# removed reducer.go, tile.B  (op_…)
```

A button and the reducer that handles it reference each other, so neither can go alone, and `--cascade` would take every tile that shows the button as well. Named together they go, and when any other definition references one of them the op is refused, names that reference and writes nothing. With `--cascade` the dependents of each named definition go too. A name written twice counts once.

An `effect` declared under the name of a [standard effect](./stdlib.md#_2-6-standard-effects) ([E0234](./errors.md#e0234-reserved-effect-name)) has no dependents. Once the declaration is gone its name is still the built-in's, so an `emit`, an `app.init` entry or an `on=<name>.ok` / `.err` reducer that uses it does not dangle: `kumiki remove app.kumiki effect.navigate` removes the declaration alone, with `--cascade` or without. The program it leaves is validated as every edit's is, so the remove is refused when an `emit` or `app.init` entry passes an argument the built-in does not take, or when `app.caps` lacks the built-in's capability. Any other error the program has, such as the `E0234` of a second effect declared under a standard name, stays and is listed, so several such declarations are removed one at a time.

`kumiki patch revert` of that remove is refused, since it would declare the effect under the reserved name again.

The `remove` op of a cascade or of several names lists every definition it took in `removed`, the requested ones first, and records each one's body in `bodies`. `kumiki patch revert` of that op restores all of them as **one** `add` op: the first requested definition is its `layer` / `name` / `body`, and the others are its `with` list. The bodies are the ones recorded on the remove, so they are what the file held at that moment, even when a rename has since rewritten a dependent without logging its new body. Each definition is written back as the `text` the remove recorded, `gap` lines after the end of the definition it followed (`after`, under the name renames have given that one since), or after the start of the file, so reverting a remove right after it leaves the file as it was before it, but for a definition that shared a line with another: that one goes back on a line of its own, before the line it shared when it opened that line and after it otherwise. A comment that ended the shared line stays with the definition left on it. When the remove takes every definition on that line, the last one it takes has the line to itself by then, so its `text` is the whole line, the comment included, and the comment goes back with it: on the line `slot step : Int = 2   reducer inc on=ui.click(IncBtn) do= count := count + step  # note`, reverting `remove slot.step --cascade` writes `slot step : Int = 2` on a line of its own and `reducer inc on=ui.click(IncBtn) do= count := count + step  # note` on the next. When fewer lines than that now lie between the definition it followed and the next one, it goes right above the next one and the comment lines over it. When the file ends before that line, the lines up to it are written as blank lines, and the definition ends with a line break unless it recorded `last`. When the definition it followed is no longer in the file, it goes where that one stood, as the `remove` that took it recorded, `gap` lines further on, or where the one before that stood when that one is gone as well, and so on, so removes reverted oldest first go back where they stood, as they do newest first. Only when no `remove` recorded where the definition it followed stood, because that one was deleted by hand or by an op logged before `text` existed, does it go at the end of the file, as `add` writes one. A `remove` logged before `text` existed writes each body at the end of the file, as `add` does. A `remove` logged before `bodies` existed falls back to the last body the op log recorded for each name before the remove; if any of them cannot be found, the revert writes nothing, exits `1`, and names the definitions it could not restore. A cascade logged without `removed` is refused outright, because what it removed is unknown. A revert never reports a partial restore as success.

Reverting that `add` removes exactly the set it added: the named definition and every member of `with`. It does not re-derive the set from what references the named definition now, so a member that no longer depends on it is still removed. A member renamed since is removed under its new name ([§9.5.3](#_9-5-3-names-at-display-time)). It is refused, before anything is written, if a member is no longer in the file (removed since) or if a definition outside the set references a member; the error names each such reference as `<outside> references <member>`. A member locked by another agent refuses it too, as for any op ([§9.8.3](#_9-8-3-task-boundaries)): the file is left byte-identical and nothing is logged. The same holds for each definition the restoring `add` puts back. `patch apply` of a `remove` that carries `removed` likewise removes that recorded set, under the same refusals, except that a reference from outside it is for the bundle to settle ([§9.2.2](#_9-2-2-write-commands)).

## 9.5 hash Computation and Reference Resolution

### 9.5.1 hash Computation

```
canonical(body) = the tokens of the body, a reference to a definition replaced by its layer and hash
hash(def)       = sha256(canonical(def.body), the hashes of its direct dependencies in order)
```

`kumiki view --hash` prints the first 16 hexadecimal digits.

No definition's name is part of the hash. The definition's own name is left out, and a reference to another definition counts as that definition's hash, not as its spelling. Whitespace and comments are not part of it either. So a rename leaves the hash of the renamed definition, and of every definition that references it, as it was, and so does a change of whitespace or comments. A `depends-on` digest recorded before a rename still matches `kumiki view --hash` of the dependency after it. A change to what a body says (`Int = 0` to `Int = 1`) changes the hash of that definition and of every definition that depends on it, with the one known exception below. Two definitions that differ only in their names, such as `slot a : Int = 0` and `slot b : Int = 0`, have the same hash. The hash reads the definition's text from its first token to its last (§9.2.1), so it is the same whether the definition has its lines to itself or shares one with another definition.

Definitions that refer to each other in a cycle, such as two mutually recursive types, are hashed as one unit, since none of their hashes can be computed before the others'. Within the unit, a reference from one member to another counts as what that member says, with its own references to members of the unit left out, rather than as its hash, and every member's hash covers what every member of the unit says. So a member's hash is the same whichever member is reached first, and a `depends-on` digest of a member matches its `kumiki view --hash`.

Known limitation: a reference counts as the hash of the definition it names, and two definitions that differ only in their names share a hash, so a reference to one of them counts the same as a reference to the other. `a := b` and `b := a` hash alike when `slot a` and `slot b` are both `Int = 0`, though the two slots are separate state. A test's `slots` keys are references too, so with the same two slots a test whose `given` is `{slots: {a: 1, b: 2}, …}` and one whose `given` is `{slots: {b: 1, a: 2}, …}` also hash alike.

### 9.5.2 Reference Resolution

The text of a program references a definition by name, and so does the op log. What a name refers to is read off the program each time a verb needs it, by the rules of the checker and the build:

- A name written where a tile belongs (`column(leaf)`) refers to the tile of that name even when a slot or a `fn` shares it, and where a value belongs (`text(leaf)`) to the value ([Language §1.7.1](./language.md#_1-7-1-syntax)), so `refs`, `rename` and `remove --cascade` follow the definition the checker and the build resolve there
- Where a tile is expected (a `when` / `if` / `for` / `match` arm, a container's child, a tile body, a tile-test's `expect`), a name no program tile has refers to the slot or `fn` of that name, which the checker reports there as a value, not a tile ([E0128](./errors.md#e0128-value-as-child)). So does a builtin tile's name written alone that a slot or `fn` has (`when(c, divider)` beside `slot divider`); with its call or a prop block (`divider()`) it is the builtin and refers to nothing. A binding in scope of the name is a local, which refers to nothing either. So `refs` lists the read, and `rename` rewrites it: the rename is written, and lists the program's own E0128, now at the new name, among the errors that are still there. A new name that a program tile has is refused before that, since the read would come to read that tile, and so is a builtin tile's name where the read is a call, as `twice()` would become `divider()` (§9.2.2)

### 9.5.3 Names at Display Time

The op log names a definition as it was called when the op was logged, and `view --history` and `patch revert` follow it from there to the name it has now. A rename changes a definition's name, not which definition it is. A remove ends the definition: one added under its name afterwards, or renamed to it, is another definition. Only `kumiki patch revert` of that remove puts the same one back, as the `add` it logs records in `reverts` (§9.3.2), so ops can be undone in reverse order across a remove: once the remove is undone, `patch revert` of an op made before it acts on the definition as if it had never left, and `view --history` lists the ops made before the remove, the remove and the restore. A remove undone more than once puts back a copy each time, and the definition is then the copy put back last of those still in the file: the others are left as they are, and it is ended only once they all are. After `kumiki rename app.kumiki slot.count total`:

- `kumiki view app.kumiki slot.total --history` lists the ops made on the definition while it was `slot.count`, back to the op that added it, then the rename, then the ops made since. Ops on an earlier definition that was called `slot.total` and removed stay listed too. `slot.count` keeps listing the ops made under it, as that name's history, including the ops on an earlier definition that was called `slot.count` and removed; `slot.total` does not list those.
- `kumiki patch revert` of an op made before the rename acts on the definition under the name it has now. Reverting a `replace` of `slot.count` restores the earlier body on `slot.total`, even if another definition has taken the name `slot.count` since. The earlier body is looked up under whichever name the definition had when the op log recorded it. Where that body names the definition itself, as its own name and in each reference to itself (a recursive type or fn), it is written with the name the definition has now, at the positions a rename rewrites, so it refers to itself rather than to whatever has its earlier name.
- `kumiki patch revert` of an op on a definition that a later op removed is refused before anything is written, naming the op that ended it: `patch revert: <op> replaced slot.count, which is no longer in the program: <op> removed slot.count; nothing was written`. That holds whatever has the name now, a definition added under it or renamed to it since included, until the remove is undone. A restore logged before `reverts` existed does not say what it undid, so there the removed definition stays ended.

## 9.6 Error Codes and Automatic Repair

Every error is structured. `kumiki check app.kumiki --json` prints this for a program whose `tile.Rows` misspells `slot todos`:

```json
[
  {
    "code": "E0103",
    "kind": "undef-ref",
    "message": "Reference to undefined name \"tods\"",
    "file": "app.kumiki",
    "line": 4,
    "col": 12,
    "definition": "tile.Rows",
    "severity": "error"
  }
]
```

Each diagnostic has the fields of [Errors](./errors.md#the-form-of-an-error), with its position as `line` and `col`, `severity` always there, and two more. `file` is the file it is in, as a path from the program's directory, or the name of a program's one file; `line` counts from the start of that file. A diagnostic that is of the program and of none of its files, as `E0003` is of a directory with no `app`, has no `file`. `definition` is the qualified name of the definition it is in, which `view`, `replace` and `edit` take; it is absent when the place is in none, as for a program that does not parse or has no `app`. Warnings come before errors.

The repair is not among the fields: `kumiki fix app.kumiki` proposes it, under the diagnostic it is for.

```text
error E0103 undef-ref at 4:12: Reference to undefined name "tods"
  fix: replace "tods" with "todos" at 4:12
```

### 9.6.1 Where the codes are defined

[Error Code Specification](./errors.md) defines every code, normatively and in one place: what raises it, the message it carries, and the fix. Nothing here restates them — a second table is how `E0302` came to mean both "direct effect call" and "unknown capability", and a code whose meaning depends on which document you opened is not the permanent contract errors.md says it is.

For automatic repair, the column that matters is errors.md's own **Auto-patch Coverage** table: it says, per code, whether `kumiki fix` can repair it and by what strategy. The loop below consumes that.

### 9.6.2 Automatic Repair Loop

```bash
# Exits 0 once app.kumiki has no error, and 1 when ten rounds did not get there.
for round in $(seq 10); do
    errors=$(kumiki check app.kumiki --json) && exit 0
    [ -n "$errors" ] || exit 1                  # nothing was checked, and stderr says why
    kumiki fix app.kumiki --apply && exit 0     # what has one repair needs no decision
    kumiki check app.kumiki --json |
        jq -c 'map(select(.severity == "error")) | first' |
        ai-fix app.kumiki                       # the agent: a diagnostic in, an op out
done
exit 1
```

`kumiki fix --apply` repairs what [Auto-patch Coverage](./errors.md#auto-patch-coverage) lists, and exits `0` when no error is left. Only what it cannot repair reaches the AI's context, one error at a time. `ai-fix` stands for the agent: it reads the diagnostic, reads its `definition` with `kumiki view`, and answers with an op such as `kumiki replace`. An op that would add an error is refused (§9.2.2), so a round never leaves the program with more of them.

## 9.7 MCP Server

`@kumikijs/mcp` is a Model Context Protocol server, over stdio, whose tools an AI agent can call directly:

```bash
npx @kumikijs/mcp
```

The server is bound to no file. A tool that works on a program takes the `.kumiki` file's `path` on each call, and the tools whose `path` is optional take either it or the program's text as `source`.

The tools provided (an argument marked `?` may be left out):

<!-- tools:start -->

| tool name | Arguments | Return value |
|---|---|---|
| `kumiki_check` | `source?: string, path?: string, capabilities?: string[], strictA11y?: bool, strictIcons?: bool, strictSelectorId?: bool` | diagnostic list (JSON); each entry's `severity` is `"error"` or `"warning"`, never omitted, and, where one is set, carries the field `kumiki fix` decides its repair by ([Errors](./errors.md#the-form-of-an-error)) |
| `kumiki_build` | `source?: string, path?: string, includeJs?: bool, capabilities?: string[]` | a size summary, or the generated JS with `includeJs`; then the compile's warnings, if any |
| `kumiki_smoke` | `source?: string, path?: string, capabilities?: string[]` | the verdict of `kumiki smoke` ([Testing](./testing.md)); then the compile's warnings, if any |
| `kumiki_run_scenario` | `scenario: object, source?: string, path?: string, capabilities?: string[]` | the per-step trace of `kumiki run`, with the slots each step changed, the effects it emitted and, where it failed, the page's text ([Testing](./testing.md)); then the compile's warnings, if any |
| `kumiki_test` | `path: string, filter?: string, capabilities?: string[]` | pass/fail report of the file's `test` definitions (JSON); then the compile's warnings, if any |
| `kumiki_fix` | `path: string, apply?: bool, only?: string, capabilities?: string[]` | each diagnostic on a line, with the repair of one that has any on an indented `fix: …` line under it; or, with `apply`, what was written and the diagnostics that remain (JSON). `only` limits it to one code |
| `kumiki_auto_patch` | `path: string, testName: string, apply?: bool, capabilities?: string[]` | the outcome of repairing the file from that failing test (JSON); its `status` says what was proposed, written or refused |
| `kumiki_list` | `path: string, layer?: string` | list of definition names |
| `kumiki_view` | `path: string, name: string, withDeps?: bool` | definition text |
| `kumiki_refs` | `path: string, name: string` | list of referrers |
| `kumiki_add` | `path: string, layer: string, name: string, body: string, file?: string` | op-id |
| `kumiki_replace` | `path: string, name: string, body: string` | op-id + the clauses and parameters dropped |
| `kumiki_edit` | `path: string, name: string, patch: object` | op-id |
| `kumiki_rename` | `path: string, name: string, newName: string` | op-id |
| `kumiki_remove` | `path: string, name: string \| string[], cascade?: bool` | op-id + the names removed ([§9.4.1](#_9-4-1-pre-check-at-op-issuance)) |
| `kumiki_patch_apply` | `path: string, ops: object[]` | the op-id of each op, all applied as one write ([§9.2.2](#_9-2-2-write-commands)) |
| `kumiki_history` | `path: string, name: string` | op history |
| `kumiki_episode` | `path: string, episodeId: string` | the episode with that id (JSON) |
| `kumiki_episode_list` | `path: string, limit?: number` | summaries of the latest episodes, newest first (20 unless `limit` says otherwise) |
| `kumiki_episode_tail` | `path: string, n?: number` | the latest episodes in full, newest first (5 unless `n` says otherwise) |
| `kumiki_skills_list` | — | the skills, one per line as `name  description` (§9.2.6) |
| `kumiki_skills_get` | `name: string` | what `kumiki skills get` prints for the skill (§9.2.6) |
| `kumiki_explain` | `code: string` | what `kumiki explain` prints for the code (§9.2.6) |
| `kumiki_spec_list` | — | the spec documents, one per line (§9.2.6) |
| `kumiki_spec_get` | `doc: string` | what `kumiki spec` prints for the document (§9.2.6) |
| `kumiki_spec_search` | `query: string` | the spec lines containing the query, as `doc:line  text` |

<!-- tools:end -->

The `name` of a definition is its qualified name, `<layer>.<name>` (`slot.count`). `kumiki_add` takes the bare name (`count`), beside `layer`, and so does the `newName` of `kumiki_rename`. An op of `kumiki_patch_apply` is an op log's: `{op, layer, name}` with the bare name, and `body`, `patch`, `newName` or `cascade` as its kind needs.

`capabilities` are the project-registered capabilities `app.caps` may name ([Standard Capabilities](./stdlib.md#_2-5-standard-capabilities)). Left out, they are the ones the nearest `kumiki.caps.json` at or above `path` registers, and none for a `source`.

`kumiki_list`, `kumiki_view`, `kumiki_replace`, `kumiki_edit`, `kumiki_rename` and `kumiki_remove` take a definition from its first token to its last, as the CLI verbs of the same names do (§9.2.1, §9.2.2).

Calls may be made in parallel. Each reports the program it was given, whatever else the server is running. `kumiki_smoke`, `kumiki_run_scenario`, `kumiki_test` and `kumiki_auto_patch` run programs on the server's one headless page, so their runs take turns there, each on a page with empty storage at `/`. `kumiki_auto_patch` repairs the file as it stands when its turn comes.

A call the client cancels does not hold up the calls behind it. One still waiting for its turn is left out. A `kumiki_smoke` or `kumiki_run_scenario` that is running ends at once if it is waiting, in a `wait` step among others, and otherwise at its next wait. A `kumiki_auto_patch` that is running writes nothing more.

From the AI, these are called in place of file operations.

## 9.8 Agent Parallel Development Protocol

Coordination when multiple agents edit one program at the same time:

### 9.8.1 Concurrency

- An op is made on the program as it is when the op runs, not on the one the agent read. A write verb holds the file's write lock while it reads the program, checks what the op would leave and writes it (§9.2.2), so the ops of several agents land one after another and none is silently lost.
- An op names one definition, so two agents that change different definitions of one file do not conflict, in whichever order their ops land.
- Of two ops that `replace` one definition, the later one stands. The log has both, and the text the later one wrote over is its `prev` (§9.3.2).
- Agents that work on copies of a program, such as branches or worktrees, bring them together as any text files are brought together. The verbs do not merge programs.

### 9.8.2 A Refused op

Nobody reserves a definition before editing it, so the program may have changed since the agent read it. An op that is no longer sound is refused, with exit code `1` and nothing written (§9.2.2): its definition is gone, what it references is gone, or the text an `edit` replaces is not there any more. The agent then reads the definition again and makes the op anew.

### 9.8.3 Task Boundaries

We want to avoid multiple agents editing the same definition. Task splitting is done by the unit of "**the domain of definition names**":

```
agent-1: slot.todos*, reducer.todo-*, tile.Todo*
agent-2: slot.user*,  reducer.user-*, tile.User*
agent-3: slot.route,  reducer.route-*
```

This is a convention. An **ownership lock**, which is optional, holds the agents to it:

```bash
kumiki lock app.kumiki agent-1 'slot.todos*,reducer.todo-*'
```

An op another agent makes on a definition the pattern covers is refused. The agent an op is from is what `KUMIKI_AUTHOR` holds when it is made, such as `agent-1` (§9.3.2).

A pattern is a comma-separated list of globs over qualified names. The whitespace around each glob is ignored and an empty glob is dropped, and a pattern names at least one glob: one that names none, like `','`, is refused before the file is read, as an argument of the wrong shape, and the command exits `2` (§9.2.5). In a glob, `*` stands for any run of characters, dots included, and every other character stands for itself. `lock` grants the globs to the agent unless one of them overlaps a pattern another agent holds, that is, unless some name with exactly one dot, the shape of every qualified name, could match both; in a qualified name that dot is the one between its layer and its name. A glob that matches no qualified name may therefore still be refused (`slot.count?` overlaps `slot.*`); such a glob locks nothing, so nothing is lost. `slot.count` and `slot.*` overlap, and so do `slot.a*` and `slot.*b`, though neither contains the other: both match `slot.ab`. `slot.a*` and `*.inc` do not, since only a name with a second dot, like `slot.a.inc`, matches both. Granting an overlapping pattern would leave each agent refused by the other's lock on the names both match, so nobody could edit them. An overlap refuses the whole request: the command exits `1`, the lock file is left unchanged, and the message names the overlapping pattern and the agent holding it, says that none of the request was granted, and says that the holder has to `unlock` first or the request has to ask for a glob that does not overlap. Only other agents' patterns are compared: a glob is never refused for overlapping one the agent itself holds. `unlock` releases every pattern the agent holds. For an agent that holds none it exits `1`, the lock file is neither created nor rewritten, and the message names the agents that do hold a lock, or says that none does. Like every verb, `lock` and `unlock` refuse a path with no file at it (§9.2.5), so an agent that mistypes the path is told so rather than granted a lock that guards nothing.

The lock is checked against **every definition the op touches**, not only the one the verb names. What the op touched is read off the source, not off the verb: once the source the op would write passes validation, the definitions before and after it are compared by qualified name, and every one that was added, removed, or whose text changed is checked. That covers each dependent a `remove --cascade` removes, the new name a `rename` creates and each definition whose text it rewrites, and a definition that a `replace`, `add` or `edit` body brings in with it (a `replace` of `slot.count` whose body goes on to a line `slot todosX : Int = 0` creates `slot.todosX`). One locked definition among them rejects the whole op before it is written: the file is left byte-identical, no op is logged, the command exits `1`, and the message names the first locked definition in qualified-name order and its owner. The named definition is also checked before anything is written. `patch apply`, `patch revert` and the MCP editing tools go through the same mutators, so the same check applies to them. A repair is checked the same way, against the source it would write: `fix --apply` and `fix --auto-patch --apply`, and the MCP tools `kumiki_fix` and `kumiki_auto_patch` with `apply`, do not write a repair that touches a definition locked by another agent. `fix` exits `1` and prints the same message on stderr; the MCP tools return it as `blocked` with `reason: "locked"` and that `message`, flagged `isError`. The lock is asked before the regression gate, so a repair both would refuse is refused as `locked`, and a repair the lock refuses is neither re-checked nor run against the tests. It is asked again under the write lock, against the lock file as it is then (§9.2.2).

The locks are kept in the lock file `<file>.kumiki-locks.json`, which `lock` and `unlock` write in one shape: `{"entries": [{"agent": "agent-1", "patterns": ["slot.todos*", "reducer.todo-*"]}]}`, an entry for each agent that holds a lock, with the globs it holds. With no lock file, nothing is locked, and one that starts with a UTF-8 byte order mark is read without it. Every command that reads the lock file (each op, whether a verb, `patch` or an MCP tool runs it, each repair `fix` or an MCP repair tool writes, and `lock` and `unlock`) refuses one that cannot be read, is not JSON, or is not that shape, such as one whose `entries` is not a list, an entry without `agent` text, or `patterns` that is not a list of text, rather than act on a lock table it misread. It exits `1`, leaves the source file and the lock file as they were, and logs no op; an MCP tool answers with the error envelope `{"error": {"kind": "lock-file", "message": …}}`, so a client can tell it from a lock violation. The message names the lock file, resolved against the working directory, and what is wrong with it: the error reading it, the parser's error if it is not JSON, which says where the parser stopped, or the first part not in that shape, naming a field by its path in the file where there is one. It says to fix the file to the shape `lock` writes or delete it, which releases every lock: `Lock file "/abs/app.kumiki.kumiki-locks.json" is unreadable: entries[0].patterns is not a list. …`. Fields `lock` does not write, in the file or in an entry, are ignored, and kept when `lock` or `unlock` rewrites the file. An entry whose `patterns` is an empty list locks nothing, and `unlock` releases it. Two entries for one agent are both read, and `unlock` releases both.

## 9.9 The Relationship Between episode and op

The runtime episode log is recorded against the build artifact. ops are **the edit history of the source**. The two are separated:

| | op log | episode log |
|---|---|---|
| Target | changes to source definitions | runtime state changes |
| Persisted to | `<file>.kumiki-ops.jsonl`, beside the program | the file `--episode-log` names |
| Purpose | history (`view --history`) and undo (`patch revert`) | debugging / replay test |
| Unit | op | reducer execution + effect result |

→ The episode log is in [Runtime](./runtime.md).

## 9.10 The Files of a Program {#_9-10-filesystem-compatibility-layer}

A program on the disk is one `.kumiki` file, or a directory whose name ends in `.kumiki` that holds the files of the program ([Language §1.1.2](./language.md#_1-1-2-the-files-of-a-program)). Every verb takes either, and so does the `path` of an MCP tool. A directory differs in this:

- **A place names its file.** `kumiki list` gives `slot     filter  (tasks/filter.kumiki:3-3)`, `kumiki refs` gives the path of the file and the line in it, and a diagnostic is `error E0103 undef-ref at tasks/filter.kumiki:9:14: …`. A diagnostic in JSON has the file as `file`, a path from the directory, and `line` is the line in it; one that is in none of the files has no `file`.
- **`add` takes the file the definition goes to**: `kumiki add app.kumiki slot filter 'Text = ""' --file tasks/filter.kumiki`, and `file` in `kumiki_add`. It is a path from the directory, it ends in `.kumiki`, no name in it starts with `.`, and the definition goes to the end of that file. One the program does not have yet is created, and the directories above it. Without it the op is rejected, and the message lists the files there are. A program in one file has no choice of file, so there `--file` is rejected.
- **Every other write op goes by the definition's name.** `replace`, `edit`, `rename`, `remove` and `fix` write each file that holds something they change, and leave the others alone. A file whose last definition is removed stays, empty.
- **A write takes the directory, not one of its files.** A write op, `lock` and `unlock` are rejected when they are given a file of a program directory, and the message names the directory: its locks and its op log are the ones that cover the file, and its other files name what the file defines. A directory that holds a `package.json` is a project here, whatever its name is.
- **The op log says which file**, as `file` (§9.3.2). `patch revert` of a `remove` puts each definition back in the file it was in. When that file is gone, it goes to the file that the definition it followed is in now, and when nothing it followed is left, its own file is created again. A `remove` logged while the program was one file names none; if nothing its definition followed is left either, the revert is refused and nothing is written. So is one that would create a file at a path `add` does not take. `patch apply` to a directory rejects an `add` with no `file`. On a program in one file it leaves out the `file` an op has.
- **What belongs to the program is beside the directory**: the op log is `app.kumiki.kumiki-ops.jsonl`, and the locks and the episode log are named the same way. One write lock is held for all of the files.
- **Each file is replaced on its own** (§9.2.2), so while an op that changes several is writing, another reader can find the new text of one and the old text of the next. When one of them cannot be written, those written before it are put back and the op is rejected.

Moving a definition from one file to another is an edit of the text, not an op: its name, its hash and its references stay, and so does its history.

## 9.11 Design Decision Record

| Decision | Rationale |
|---|---|
| Edits are structured ops, not file diffs | Semantically safe in parallel merges |
| Referential integrity checked as the op is written, on the program as it is then | Two ops that are each sound cannot leave a reference to nothing |
| Automatic repair loop | Structurally shortens the AI's debugging cycle |
| Provide an MCP server | Usable directly from AI agents |
| Optional ownership lock | Mechanizes the convention for parallel development |
| The source is the text of the program, in ordinary files | Coexists with existing tools (Git/editors) |

---

## 9.12 Next

- Runtime implementation details → [Runtime](./runtime.md)
- Complete examples → [examples/](https://github.com/kumikijs/Kumiki/tree/main/packages/examples)
