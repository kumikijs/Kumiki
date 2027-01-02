---
name: iterate
description: Turn requirements into a scenario and loop write, run, diagnose and patch until it passes, without a human clicking through the app. Also how a headless run answers the HTTP requests an app sends.
---

# Iterating on a Kumiki app without a human in the loop

The user states the requirements once. You close the loop yourself: write the app, run it, read
its real state, fix, and repeat — rather than shipping something that compiles and asking the
user to click through it.

Kumiki makes this tractable: **state is explicit** (slots), so the oracle is the app's state, not
scraped pixels; **events are named** (reducers), so you drive the app precisely; and **effects are
mocked at the capability boundary**, so a run is deterministic and never reaches the network.

## The loop

1. **Write** the app (`kumiki skills get author`).
2. **Check and build**: `kumiki check`, `kumiki build`. On a diagnostic, `kumiki skills get debug`.
3. **Smoke**: `kumiki smoke`. It mounts the app at each route and exercises the UI. Give a route with
   a parameter a path, `--path /notes/1`, or it is listed as `not visited`. An app that sends HTTP
   requests needs their responses in a file first: "HTTP without a network", below.
4. **Write the scenario** — the acceptance criteria, made runnable. Translate the user's
   requirements, not your implementation, into steps with assertions on **state**:

   ```json
   {
     "steps": [
       { "do": { "fill": "input[placeholder='Title']", "value": "Fix login" },
         "expect": { "state": { "draft.title": "Fix login" } } },
       { "label": "create", "do": { "clickText": "Create issue" },
         "expect": { "noErrors": true, "state": { "draft.title": "" },
                     "domIncludes": ["Fix login"] } }
     ],
     "effects": { "saveIssues": [{ "outcome": "ok" }] }
   }
   ```

5. **Run** it: `kumiki run app.kumiki scenario.json`. It prints each step's status and, for a
   step that fails, the expected-vs-got assert and any error, refusal or diagnostic. The MCP tool
   `kumiki_run_scenario` also returns, for each step, the slots it changed (`changed:`) and the
   effects it emitted with their input (`emits:`), and the page's text for a step that failed
   (`page:`).
   A dotted `state` path is looked up literally, so it needs a key the scenario can predict: a map
   keyed by `T.fresh()` gets a new id every run, so assert on a slot with a fixed key, or on the
   text.
6. **Diagnose from the trace**, not from guesses. An `action failed:` line means the action
   never ran, and the app threw nothing: a selector that matches nothing, a control the platform
   refuses (disabled or read-only), or a form that holds its submit back. Fix the step, unless the
   app was meant to take the action. An `error:` line is the app's: a panic, or a throw that
   escaped it while the action ran (`dispatch save threw: …`). A refusal the step asks for (`actionErrorIncludes`) shows as
   `expected refusal:` instead.
7. **Patch** the one definition at fault (`kumiki replace app.kumiki tile.App …`) and go to 2.
   Stop when the scenario passes.

## The scenario vocabulary

`kumiki spec testing/scenarios` is the full reference. The parts used most:

- **Actions** (`do`): `fill` + `value`, `clickText`, `click` (a CSS selector), `choose` + `value`,
  `submit`, `focus`, `blur`, `key` + `value` (written as in `ui.key`: `"shift+Enter"`), `hover`,
  `navigate`, `wait` (ms), and `dispatch` (fire a reducer by name). Prefer the DOM actions to
  `dispatch`, which skips the wiring you want to prove.
- **Assertions** (`expect`): `noErrors`, `state` (a partial match; keys may be dotted paths, and
  `route.path` says where the app is), `emits` (every effect that ran in the step, in order:
  `["save"]`, `[{ "effect": "save", "input": { "id": 1 } }]`, or `[]` for none),
  `domIncludes` / `domExcludes`, `errorIncludes` (an error the step means to cause),
  `actionErrorIncludes` (a control the platform refuses, or a form that holds its submit back), and
  `boundaryFired` (whether an `error-boundary` caught a panic; `noErrors` passes on one). The
  `…Includes` / `…Excludes` ones take one text or a list of them.
- **Effects**: per-effect queues of `{ "outcome": "ok" | "err", "value": … }`, answered in order;
  the last one repeats. `value` is what the effect's `.ok` or `.err` reducer receives as `$1`: the
  JSON a server would send, or the form of `state`, and of the type in `out=` either way. With
  `"after": 200` the answer takes that many milliseconds, which shows a page that waits, or a second
  click before the first answer. An effect with `out=Stream(T, E)` is given its parts first,
  `{ "items": [{ "value": … }, …], "outcome": "ok" }`; without an `outcome` it stays open. An effect with no queue answers `ok` with no value.

- **Time and chance**: `"time": "2026-03-07T09:00:00Z"` beside `steps` opens the app at that time,
  and the time then moves only by `wait`, which takes no time: `{"wait": 60000}` runs a
  `timer(60s)`, `{"wait": 259200000}` is three days later. `"random": [0.5]` and
  `"fresh": ["id-1"]` are what `random()` and `T.fresh()` give, in order. In a `test`, `given` takes
  the same three: `given={time: Time.parse("2026-03-07T09:00:00Z").get, random: [0.5]}`.

A misspelled key, a value of the wrong shape, and an effect name the app does not have are reported
before the app is mounted, all at once, as `step 0 (scenario document)`.

A value in `state`, or in an effect's `value`, is written the way the program holds it: a record
and a `Map` as an object, a `List` as an array, and a variant as an object that names it in `_tag`
and carries its payloads in `_0`, `_1`, … — `{"_tag": "Loaded"}`, `{"_tag": "Some", "_0": 3}`,
`{"_tag": "None"}`. A variant is never the bare text `"Loaded"`.

Assert on state before text: state is the app's meaning, text is incidental.

Keep the scenario beside the source (`app.scenario.json`), in the project: it is the app's
acceptance test, and whoever changes the app next runs it again.

## HTTP without a network

Neither `smoke` nor a scenario sends a request, so both need to be told what the server answers.

**`smoke`** runs the app's HTTP effects for real, against a file of responses beside the source:
`app.http.json` for `app.kumiki`, whether that is a file or a program directory. A request the file
does not answer fails the run and names the key to add.

```json
{
  "GET /notes": [
    { "json": [] },
    { "json": [{ "id": "n1", "title": "First" }] }
  ],
  "POST /notes": { "status": 201, "json": { "id": "n1", "title": "First" } },
  "DELETE /notes/n1": { "status": 204 }
}
```

- A key is the method in capitals and the whole path of the URL the request goes to. Only the
  origin is left out: under `base-url: "https://api.example.com"` a request for `/notes` is
  `"GET /notes"`, and under `base-url: "https://api.example.com/v1"` it is `"GET /v1/notes"`. Add
  the query to answer that query alone (`"GET /notes?tag=a"`); a key without one answers every
  query.
- A response takes `status` (200 when left out), a body as `json` or as `text`, and `headers`.
  Nothing else: the body is not written at the top level, nor under `body`.
- A list answers the requests to its key in order, one response each, and its last one repeats.

A green `smoke` proves that each request the app sent during the run is one the file answers. It
does not prove two things:

- **What happens after the run.** `smoke` waits 20 ms after each mount and after each interaction,
  then stops the app. A request behind a retry's backoff or a `debounce` longer than that is never
  sent: the rest of a list is not read, and a response the file lacks is not reported. Show a retry
  in the scenario instead: script the effect's results in order, give the scenario a `time`, and
  add a `{"wait": …}` step longer than the backoffs.
- **That a body decodes.** A body the decoder refuses resolves the effect as an err, the `.err`
  reducer takes it, and the run stays green. `smoke` reports it, as `decode failed: missing at
  .title`, only for an effect that has no `.err` reducer: run `smoke` on a new fixture before the
  effect has one, or compare the fixture's bodies with the effect's `out` type yourself.

**A scenario** does not read that file. It answers each effect by its name, from `effects`, so no
request is built: it proves what the app does with a result of the type in `out=`, and nothing about
the request.

An effect on a capability of your own gets in `smoke` what its provider in `kumiki.providers.ts`
answers. Without one it has no answer, and `smoke` names it as `left waiting for the host` and
passes. To see what the app does with a result of your choice, write it in `app.effects.json`, in
the form of a scenario's `effects`: `{ "drops": [{ "outcome": "ok", "value": "a.txt" }] }`.

## Stopping rules

- Cap the loop at about five rounds. If the same failure survives two patches, stop guessing:
  re-read the spec for that feature (`kumiki spec --search <words>`), and consider that the framework may be
  at fault (`kumiki skills get debug`, last section).
- A requirement you cannot express as a state or text assertion is underspecified. Ask the user
  rather than inventing behavior.
