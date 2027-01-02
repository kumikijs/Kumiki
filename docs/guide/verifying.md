# Verifying an App

The CLI has four commands for verification, and each finds something different.

| Command | What it does | What it finds | What it misses | Closest to |
|---|---|---|---|---|
| [`kumiki check`](#check) | Examines the code without running it | Mistakes in syntax, types, references and permissions; warnings such as a prop with no effect | How the app behaves when it runs | `tsc` + part of a linter |
| [`kumiki smoke`](#smoke) | Starts the app and operates every control it finds | Exceptions at startup or on an interaction, a screen that shows nothing | Whether the results are right | An automatic startup check |
| [`kumiki test`](#test) | Runs the `test` definitions in the program | Wrong results of a `reducer` or a `tile` | Behavior that goes through the screen | Unit tests, such as Vitest |
| [`kumiki run`](#run) | Follows a scenario, and checks the state and the text | An app that does something other than expected | Appearance, browser-specific behavior | Integration tests with Testing Library |

`check` and `smoke` work without anything written for them. For `test` and `run`, you write the results you expect. An app that passes `check` and `smoke` does not necessarily do what you expect.

`smoke`, `test` and `run` use a virtual DOM on Node.js, not a browser. Check the appearance and how focus moves [in a browser](#browser). There is no code formatter.

The examples use the `counter.kumiki` of [Your First App](./your-first-app.md).

## `check`: find mistakes in the code {#check}

```sh
kumiki check counter.kumiki
# → ok
```

It fails when there is an `error`. With only a `warning`, it prints `ok (1 warning)` and succeeds.

| Option | Effect |
|---|---|
| `--json` | Prints the diagnostics as JSON |
| `--strict-a11y` | Also reports a button with no name, or an image with no `alt`, as an error |

## `smoke`: confirm that it starts and can be used {#smoke}

```sh
kumiki smoke counter.kumiki
# → ok — mounted, rendered, 2 interaction(s) on 1 of 1 route(s), no runtime errors
```

It opens every route, clicks the buttons, fills the inputs and submits the forms, and after each one looks for an exception or an empty screen. A route with a parameter needs a path, such as `--path /notes/1`. It does not know what the app is for: a `+1` that adds 2 passes.

For an app that sends requests, put the responses in a file beside the source: `app.http.json` for `app.kumiki`. No real server is contacted.

```json
{
  "GET /notes": { "json": [{ "id": "n1", "title": "First" }] },
  "POST /notes": { "status": 201, "json": { "id": "n2", "title": "Second" } }
}
```

## `test`: check definitions one by one {#test}

A `test` is a definition in the program. It is left out of the built app.

```kumiki part ./your-first-app.md
test incAddsOne =
    reducer-test inc
        given  = {slots: {count: 1}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 2}, effects: [save(2)]}
```

```sh
kumiki test counter.kumiki
# → PASS  incAddsOne (1ms)
#
#   1/1 passed
```

There is also a `tile-test`, which compares what a tile shows, and a `property-test`, which checks a condition over many inputs ([Testing](../spec/testing/tests.md)).

## `run`: check what the app does {#run}

Write the steps, and the state and text you expect after each, as a JSON scenario:

```json
{
  "steps": [
    {
      "do": { "clickText": "+1" },
      "expect": { "state": { "count": 1 }, "domIncludes": "4 to go" }
    },
    {
      "do": { "clickText": "Reset" },
      "expect": { "state": { "count": 0 } }
    }
  ]
}
```

```sh
kumiki run counter.kumiki counter.scenario.json
# → [ok] step 0: clickText "+1"
#   [ok] step 1: clickText "Reset"
#
#   scenario passed
```

When something differs, it prints the value that did:

```
[FAIL] step 0: clickText "+1"
    assert: state count: expected 2, got 1
```

`kumiki run` does not read `app.http.json`. Write the result of each request in the scenario's `effects`, under the name of the `effect`:

```json
{
  "steps": [{ "do": { "clickText": "Save" }, "expect": { "domIncludes": "Saved" } }],
  "effects": { "saveNote": [{ "outcome": "ok" }] }
}
```

## Check in a browser {#browser}

Look at the app with `kumiki dev`, or drive what `kumiki build` wrote with an E2E tool such as Playwright. The page's `window.__kumikiApp.live` holds the state of the app.

## Run it in CI

Each of the four commands exits with a code other than 0 when it fails.

```json
{
  "scripts": {
    "verify": "kumiki check counter.kumiki && kumiki smoke counter.kumiki && kumiki test counter.kumiki && kumiki run counter.kumiki counter.scenario.json"
  }
}
```
