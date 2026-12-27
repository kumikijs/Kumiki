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
3. **Smoke**: `kumiki smoke`. It mounts the app and exercises the UI. An app that sends HTTP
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
   `kumiki_run_scenario` returns a trace with every step's state, text and emitted effects as well.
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

`kumiki spec testing` is the full reference. The parts used most:

- **Actions** (`do`): `fill` + `value`, `clickText`, `click` (a CSS selector), `choose` + `value`,
  `submit`, `focus`, `blur`, `key` + `value`, `hover`, `navigate`, `wait` (ms), and `dispatch`
  (fire a reducer by name). Prefer the DOM actions to `dispatch`, which skips the wiring you want
  to prove.
- **Assertions** (`expect`): `noErrors`, `state` (a partial match; keys may be dotted paths),
  `domIncludes` / `domExcludes`, `errorIncludes` (an error the step means to cause),
  `actionErrorIncludes` (a control the platform refuses, or a form that holds its submit back), and
  `boundaryFired` (whether an `error-boundary` caught a panic; `noErrors` passes on one).
- **Effects**: per-effect queues of `{ "outcome": "ok" | "err", "value": … }`, answered in order;
  the last one repeats. `value` is what the effect's `.ok` or `.err` reducer receives as `$1`. An
  effect with no queue answers `ok` with no value.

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
  "GET /notes": { "json": [{ "id": "n1", "title": "First" }] },
  "POST /notes": [{ "status": 503, "text": "busy" }, { "status": 201, "json": { "id": "n2", "title": "Second" } }],
  "DELETE /notes/n1": { "status": 204 }
}
```

- A key is the method in capitals and the path of the request's URL. The origin is not part of it,
  so `base-url: "https://api.example.com"` changes no key. Add the query to answer that query alone
  (`"GET /notes?tag=a"`); a key without one answers every query.
- A response takes `status` (200 when left out), a body as `json` or as `text`, and `headers`.
  Nothing else: the body is not written at the top level, nor under `body`.
- A list is answered in order and its last response repeats, which is how a retry is shown failing
  and then succeeding.

**A scenario** does not read that file. It answers each effect by its name, from `effects`, so the
request is never built: what a scenario proves about an HTTP effect is what the app does with its
result, and `smoke` with the fixture proves the request and the decoding.

## Stopping rules

- Cap the loop at about five rounds. If the same failure survives two patches, stop guessing:
  re-read the spec for that feature (`kumiki spec <doc>`), and consider that the framework may be
  at fault (`kumiki skills get debug`, last section).
- A requirement you cannot express as a state or text assertion is underspecified. Ask the user
  rather than inventing behavior.
