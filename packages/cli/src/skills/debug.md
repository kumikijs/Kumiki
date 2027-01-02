---
name: debug
description: Read a Kumiki diagnostic, let `kumiki fix` repair it, and chase an app that checks but misbehaves when it runs.
---

# Debugging Kumiki

## Read the diagnostic

```sh
kumiki check app.kumiki
```

Each diagnostic is one line that leads with its severity, code and position:

```
error E0103 undef-ref at 4:30: Reference to undefined name "total"
warning W0212 … at 2:17: …
```

A definition that does not parse has one diagnostic, `error E0000 parse-error at L:C: …`, for the
first place that cannot be read. The others are checked in the same run, but what may only be wrong
because of it, such as a reference to its name, is held back: repair each `E0000`, then check again.
`kumiki list` marks these definitions, and `kumiki replace` and `kumiki edit` take them like any
other.

`kumiki check app.kumiki --json` prints the same diagnostics as one JSON array for a script to read,
`[]` when there is none. Each has the `file`, `line` and `col` it is at, and as `definition` the
name `kumiki view` and `kumiki replace` take.

For every code, run `kumiki explain <code>` (`kumiki explain E0103`). It prints that code's entry
in the spec: the rule, an example that breaks it, and the fix. Read it before changing anything.
`kumiki spec errors/diagnostics` lists every code.

- `error` lines fail `check` and `build`.
- `warning` lines do not: `check` exits `0` with `ok (1 warning)` / `ok (N warnings)`. They
  still mark real bugs — `W0212` and `W0213` are a subscription or handler that never fires, so
  its reducer never runs, and `W0233` is a link to the `/404` page. When a scenario step leaves the
  state unchanged, read the warnings first.

## Let `fix` propose a repair

```sh
kumiki fix app.kumiki          # show the planned repairs
kumiki fix app.kumiki --apply  # apply them
```

`fix` repairs:

- **names**: the closest existing name for an undefined effect, reducer, tile, type, variant,
  slot, fn, timer, theme, motion, capability, qualifier, field or method — and the name here for one of
  another language (`.toUpperCase()`, `String`, `div`);
- **an arm that an inner `match` took** (`E0208`, `E0209`): puts that `match` in `( )` or `{ }`, for
  the arm to be the outer one's;
- **a missing capability** (`E0301`): adds it to `app.caps`;
- **a section of a test's `given` / `expect`** (`E0714`): renames the key to the one close section;
- **a `for` over a `Map` / `Set`** (`E0218`): appends `.keys` / `.to-list`;
- **`$route` in a reducer whose trigger binds none** (`E0119`): reads `route` instead, unless a
  link prefetches the reducer;
- **a label written where the builtin does not read it** (`E0129`): corrects `text=`, and
  removes the positional and `text=` content of an `editable` that has a `bind=`.

It exits `1` while the file still has errors, so the dry run exits `1` when it has something to
propose — read its output, not the exit code. A `fix:` line is what `--apply` writes. A `refused:`
line is a repair it leaves out, with the error the repair would add: the name it found is not the one
meant, so look for what is.

`kumiki fix app.kumiki --auto-patch <test>` looks for the number, the text or the `Bool` that makes a
failed `test` pass, and proposes only one with which it does.

A warning is repaired only when you name its code, and a run without one says which codes have a
repair. Read what it writes: it is a start for you to fill in, not an answer.

- `kumiki fix app.kumiki W0232 --apply`: the arms a tile or statement `match` leaves out, each as
  `| Failed(_) -> ()`, which shows or does nothing. Add a variant to a union, then run it to get an
  arm to fill in at every `match` on that union.
- `kumiki fix app.kumiki W0219 --apply`: the brackets that close off an inner `match`, which
  otherwise takes the arm written for the outer one.
- `kumiki fix app.kumiki W0239 --apply`: the braces that end an `if`, a `for` or a `match` before a
  statement laid out after it. Without them the statement runs only as a part of it.
- `kumiki fix app.kumiki W0236 --apply`: the `decode: Decoder.Json(T)` an HTTP request has none of,
  `T` being what `out=` declares. Without it the answer is taken for a `T` whatever the server sent.
- `kumiki fix app.kumiki W0241 --apply`: a header looked up as `"Retry-After"` becomes
  `"retry-after"`, the name it is kept under.

It proposes nothing when two names are equally close (`close-names-tied`), for an `E0103` on a `$`
positional, and for an `E0103` whose message says where the name is declared: `it was declared …`
(in a `for` loop, an `if` branch, a match arm, a `let … in`, …) or `it is declared later …`. That
read is out of scope, not misspelled: move it into the scope that declares the name; the E0103
entry says how for each kind of scope.

An out-of-scope read whose message names **no** scope can still get a rename proposal: a name
read in another definition, before its `let` in the same body, or in its own declaration's
right-hand side (`for idx in [idx]`). Apply it only when the name really is misspelled.

## "It checks, but misbehaves when it runs"

`check` and `build` prove syntax, types and codegen. They do not prove the app runs:

1. **`kumiki smoke app.kumiki`** — does it run? It mounts the app headless at each route, drives every
   button, input and select, and reports the phase, page and interaction that threw
   (`[interaction] /notes: … is not a function (on input input[0])`) or an empty render. A route
   with a parameter is listed as `not visited` until you give it a path: `--path /notes/1`.
2. **`kumiki run app.kumiki scenario.json`** — is the result correct? Only a scenario catches
   behavior that is wrong without throwing, such as a select that always picks the last option.
   See `kumiki skills get iterate`.

Common causes: a method called on the wrong receiver (a `List` method on a `Map`), a `for`-rendered
tile without a `key`, a `bind=` whose root is not a slot (E0229), and a handler on a tile that never
fires its event (W0212 / W0213).

Two failures are the run's setup rather than the app:

- **`no HTTP fixture for GET /notes`** from `smoke`: the app sent a request, and a headless run
  never reaches the network. Put the response in the file the message names, `app.http.json` beside
  the source (`kumiki skills get iterate`, "HTTP without a network").
- **`expected "Loaded", got {"_tag":"Loaded"}`** from a scenario: a variant in `state` is an object
  that names it in `_tag`, not its bare name. Expect `{"_tag": "Loaded"}`.

## When the framework is wrong

If the spec says your program should work and it does not, reduce it to the smallest program that
shows the difference, with a scenario that pins the expected behavior, and report it at
https://github.com/kumikijs/Kumiki/issues.
