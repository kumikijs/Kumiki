# 8.7 `kumiki smoke` {#smoke}

`kumiki smoke` shows each page of an app in an HTML document without a browser, operates every control once, and fails when something breaks. It finds failures that [`kumiki check`](../tools/cli.md#check) cannot, such as a [panic](../lifecycle/errors.md#panic). It does not know whether a result is correct. Write a [`test`](./tests.md) or a [scenario](./scenarios.md) for that.

```sh
kumiki smoke app.kumiki
```

When nothing breaks, it prints:

```
ok — mounted, rendered, 4 interaction(s) on 2 of 2 route(s), no runtime errors
```

## 8.7.1 What It Does {#steps}

For each [route](#routes):

1. Open the app at the path, with empty storage.
2. Operate each control on the page once, and then those that appear, up to 40. After each, wait 20 milliseconds.
3. End the app.

| Element | Operation |
|---|---|
| `button` and others that can be clicked | click |
| `input`, `textarea` | type `smoke` |
| `check`, `switch`, `radio` | click |
| `select` | choose the last option |
| `form` | submit |
| a control in which a [key that `on=` names](../stdlib/events.md#keys) is taken | press the key |

A control that a user cannot operate, such as one with `disabled=true`, and the choice of a file are skipped.

### Routes {#routes}

| Route | Opened at |
|---|---|
| `"/todos"` | its path |
| `"/files/*"` | `/files`, or a path below it when another route takes `/files` |
| `"/todos/:id"` | the paths that are given with `--path` |
| one with [`sub-routes`](../routing/nested.md) | those of its sub-routes |
| a [redirect](../routing/routes.md#redirects) | not opened |

Nothing that one route leaves is there for the next: each opening starts from the initial value of every `slot`, empty storage and the first response of every list in [`app.http.json`](#http).

```sh
kumiki smoke app.kumiki --path /todos/1 --path /todos/2
```

A route that was not opened is named, and fails nothing.

```
ok — mounted, rendered, 4 interaction(s) on 2 of 3 route(s), no runtime errors
  not visited: /todos/:id — give a path of each with --path
```

A path that no route of the app has is an error, with the exit code 2.

## 8.7.2 What Fails {#failures}

A failure is written with its phase and the path of the page. One that is the same on several routes is written once. The stack of an error follows it, and is left out here.

```
runtime smoke failed (mounted=true, rendered=true, interactions=4, routes=2 of 2):
  [interaction] /: [kumiki] panic in reducer "add": get called on None (on click button[0] ("Add"))
  [mount] /stats: [kumiki] panic in render: Index 0 is out of range for a List of length 0
```

| `[phase]` | Cause |
|---|---|
| `[mount]` | The app threw an error as it started |
| `[initial-render]` | Nothing is shown on the page: no text, image or control |
| `[interaction]` | The app threw an error or wrote one to the console during an operation, or nothing is shown any more |
| `[async]` | The same as above, while waiting |
| `[dispose]` | The app threw an error or wrote one to the console as it ended |

Errors written to the console include these.

- a panic that no [`error-boundary`](../lifecycle/errors.md#error-boundary) receives
- a write that does not meet a [refinement](../language/types.md#refinement)
- an effect that failed without a `reducer` that takes its [`.err`](../language/effects.md#result)
- a request without [a response in the fixture](#http)
- a use of a standard [capability](../stdlib/capabilities.md) that needs an implementation of the host and is not in `kumiki.caps.json`

The run ends, and fails with `[async]`, when more than 10000 `reducer` runs follow one another, or 100000 run in all, without waiting for anything. The message names the `reducer` that would run next. A timer, and the response to a request, start the count again.

The exit code is 1 when it fails. With `--diagnostics-as-issues`, it also fails when an update of the page builds an element again instead of changing it ([Updating the page](../runtime/rendering.md#update)).

## 8.7.3 Responses to HTTP Requests {#http}

`kumiki smoke` does not use the network. It answers the requests of the app from a file next to the program, whose name is that of the program with `.http.json`: `app.http.json` for `app.kumiki`.

```json
{
  "GET /api/quote": { "json": { "text": "Make it work.", "author": "Kent Beck" } },
  "GET /api/quotes": [{ "json": [] }, { "json": [{ "id": 7 }] }],
  "POST /api/quotes": { "status": 503, "text": "busy" }
}
```

A key is the method in capital letters, a space, and the path of the URL. The host of the URL is not written.

| Key | Request that it answers |
|---|---|
| `"GET /api/quotes"` | `GET` of `/api/quotes`, with any query |
| `"GET /api/quotes?tag=a"` | only the one with that query. It comes before the one above |

A value is a response, or a list of responses. A list is used from its start, and its last response repeats.

| Field of a response | Type | Meaning | Without it |
|---|---|---|---|
| `status` | whole number from 200 to 599 | The status | 200 |
| `json` | any | The body, sent as JSON | no body |
| `text` | text | The body as it is. Not used when there is a `json` | no body |
| `headers` | record of texts | The headers | `content-type: application/json` when there is a `json` |

- A request that no key answers fails the run, even when a `reducer` takes its `.err`.
- When the file is not of this form, every mistake in it is reported and the app does not start.
- To an `effect` whose `out` is a [`Stream`](../http/streams.md#response), the whole `json` or `text` arrives at once. Write the lines or the events in `text`, and the kind in the `content-type` of `headers`.
- A [WebSocket](../http/streams.md#socket) opens, and no message arrives on it.

## 8.7.4 Results of Other Effects {#effects}

An effect on a [capability of your own](../stdlib/capabilities.md#custom) gets the result of its implementation in [`kumiki.providers.ts`](../stdlib/capabilities.md#providers). A request that the implementation sends with `fetch` is answered [from the same file](#http) as those of the app.

When there is no implementation, such as where a page of your own passes it to `mount`, the effect gets no result. That fails nothing, and the output names the effect.

```
ok — mounted, rendered, 4 interaction(s) on 2 of 2 route(s), no runtime errors
  left waiting for the host: drops (page.drops) — app.effects.json can answer
```

To give it results, write them in a file next to the program, whose name is that of the program with `.effects.json`. The file has the form of the [`effects` of a scenario](./scenarios.md#effects).

```json
{
  "drops": [
    { "outcome": "ok", "value": "notes.txt" },
    { "outcome": "err", "value": "too large" }
  ]
}
```

- Any effect can be written in it. One that is there does not run: a request is not looked for in `.http.json`.
- When the file has the name of an effect that the program does not have, or a `value` that does not fit the `out` of the effect, every mistake in it is reported and the app does not start.
