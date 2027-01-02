# 8.8 Scenarios {#scenario}

A scenario is a JSON file that lists operations on an app and the results that are expected. `kumiki run` shows the app in an HTML document without a browser, and runs the list from the top.

```json
{
  "steps": [
    { "do": { "fill": "#draft", "value": "Milk" } },
    {
      "label": "add",
      "do": { "click": "#add" },
      "expect": { "state": { "draft": "" }, "domIncludes": "Milk", "noErrors": true }
    }
  ]
}
```

This one types `Milk` in the element whose `id` is `draft`, presses the button `add`, and checks that the `slot` `draft` is empty and the page shows `Milk`.

## 8.8.1 Format {#format}

| Key | Required | Value |
|---|---|---|
| `steps` | yes | A list of [steps](#action), one or more |
| `effects` | no | [Results of effects](#effects) |
| `defaultEffect` | no | The result of an effect that is not in `effects`. `{"outcome": "ok"}` without it |
| `time` `random` `fresh` | no | [The time, and the values of `random()` and `fresh()`](#environment) |

A step is an object of these keys. It has `do`, `expect` or both.

| Key | Value |
|---|---|
| `label` | A name that the output shows |
| `do` | One [action](#action) |
| `expect` | [What to check](#expect) after the action |

The run does not start when the file has a key or a value that is not defined here.

## 8.8.2 `do` {#action}

An action is an object of one of these keys. `selector` is a CSS selector.

| Action | What it does |
|---|---|
| `{"click": selector}` | Click the element |
| `{"clickText": text}` | Click the button or link that shows the text |
| `{"fill": selector, "value": text}` | Type in an `input`, a `textarea` or an `editable`. In the first two the value is settled, as for [`ui.change`](../stdlib/events.md) |
| `{"choose": selector, "value": text}` | Choose the option of a `select` whose label is the text |
| `{"submit": selector}` | Submit the form that is, or contains, the element |
| `{"key": selector, "value": key}` | Press a key in the element. The key is written as in a [trigger](../stdlib/events.md#keys), such as `"a"` or `"shift+Enter"`. The browser's own action, such as a line break, does not happen |
| `{"focus": selector}`, `{"blur": selector}` | Give the focus to the element, take it away |
| `{"hover": selector}` | Put the pointer on the element |
| `{"navigate": path}` | Move to the path |
| `{"wait": milliseconds}` | Wait, up to 60000. With a [`time`](#environment), the time moves on without waiting |
| `{"dispatch": name, "payload": record}` | Run a `reducer` directly. `payload` holds the [values of the event](../language/reducers.md#payload) and may be left out |

After an action, it waits 20 milliseconds. To see the result of a `debounce`, a `retry` or a timer, use `wait`.

### Actions That Cannot Run {#refusal}

An action that cannot run fails its step.

| Cause | Example of the message | Can be expected |
|---|---|---|
| The control is `disabled` | `click #save: <button> is disabled, so no user gesture reaches it` | yes |
| The field is `readonly` | `fill #name="x": <input> is readonly, so it takes no typing` | yes |
| The [validation](../forms/validation.md) of the form does not pass | `submit #form: the form held the submit back — the field bound to email fails its validation` | yes |
| No element matches | `no element matching selector #ad` | no |
| A `select` has no such option | `no option "Zed" in select #pick` | no |
| The element is of another kind | `#box matched <div>, which holds no options to choose` | no |
| The program has no such `reducer` | `no reducer named "ad" — did you mean "add"?` | no |

To expect one, write a part of the message in `actionErrorIncludes`. A step that expects one fails when the action runs.

```json
{
  "do": { "click": "#save" },
  "expect": { "actionErrorIncludes": "is disabled" }
}
```

## 8.8.3 `expect` {#expect}

| Key | Value | Passes when |
|---|---|---|
| `state` | record | the [`slot` definitions and `route` have the values](#state) |
| `emits` | list of effects | exactly [these effects ran](#emits), in this order |
| `domIncludes` | text or list of texts | the page shows every text |
| `domExcludes` | text or list of texts | the page shows none of the texts |
| `noErrors` | `true` | no error happened in the step |
| `errorIncludes` | text or list of texts | each text is in an error that happened in the step |
| `actionErrorIncludes` | text or list of texts | the action was [refused](#refusal), and the message contains each text |
| `boundaryFired` | `true` or `false` | an [`error-boundary`](../lifecycle/errors.md#error-boundary) received a panic in the step (`true`), or did not (`false`) |

- An error that happens in a step without `errorIncludes` fails the step, whether or not it has `noErrors`.
- A step fails when more than 10000 `reducer` runs follow one another, or 100000 run in all, without waiting for anything, and the run ends there. The message names the `reducer` that would run next. A timer, and a scripted result with an [`after`](#effects), start the count again.
- The text of the page includes that of a [`toast`](../stdlib/effects.md#toast) and of a [`confirm`](../stdlib/effects.md#confirm).

### `state` {#state}

A key of `state` is the name of a `slot`, or a path such as `"draft.title"`. [`route`](../routing/routes.md#route) is read in the same way: `"route.path"`, `"route.params.id"`. Write values in this form.

| Type | JSON |
|---|---|
| `Int` `Float` `Text` `Bool` | the same as in JSON |
| record | an object. Only the fields that are written are compared |
| `List` | an array |
| `Map` | an object |
| `Set` | an object whose keys are the elements, each with `true` |
| union, `Option`, `Result` | an object with the name of the variant in `_tag`, and its values in `_0`, `_1`, …: `{"_tag": "Some", "_0": 3}` |
| `Bytes` | Base64 text |

### `emits` {#emits}

An item of `emits` is the name of an effect, or an object of the name and the input. The input is compared as in `state`, so the fields that are left out may have any value. An empty list passes when no effect ran.

```json
{
  "do": { "click": "#save" },
  "expect": {
    "emits": [{ "effect": "save", "input": { "title": "Milk" } }, "toast"],
    "state": { "route.path": "/" }
  }
}
```

- The list has the effects of the program and the [standard effects](../stdlib/effects.md).
- It has what ran, not what was emitted: nothing for an `emit` that a [`policy`](../language/effects.md#policy) left out, and one item for each time that a [`retry`](../language/effects.md#retry) sent the request.
- In a step without `do`, it has what ran in the last step with one. Before the first such step, it has what ran as the app opened.

## 8.8.4 `effects` {#effects}

In a scenario, an `effect` of the program does not reach the outside of the app. `effects` gives each one a list of results, used from the start. The last one repeats. The [standard effects](../stdlib/effects.md), such as `toast`, run as in a browser when they are not in `effects`.

```json
{
  "effects": {
    "load-user": [
      { "outcome": "err", "value": { "status": 503, "message": "busy", "body": { "_tag": "None" } } },
      { "outcome": "ok", "value": { "id": 1, "name": "Alice" }, "after": 200 }
    ]
  },
  "steps": [{ "do": { "click": "#load" }, "expect": { "domIncludes": "Alice" } }]
}
```

| Key | Value |
|---|---|
| `outcome` | `"ok"` or `"err"` |
| `value` | The [result or the error](#value) |
| `after` | How many milliseconds the result takes, with the same limit as `wait`. Without it, the result is there at once |
| `items` | The items of an `effect` whose `out` is a [`Stream`](../http/streams.md), ahead of the result |

### `value` {#value}

`value` is read by the type in the `out` of the effect, so it can be the [JSON](../http/json.md#types) that a server sends. The form of [`state`](#state) is read too. These types differ.

| Type | As a server sends it | As in `state` |
|---|---|---|
| `Option` | `null` or no key, and the value itself | `{"_tag": "None"}`, `{"_tag": "Some", "_0": 3}` |
| a union | as its [definition](../http/json.md#union) says: `"Low"`, `{"kind": "Due", "days": 3}` | `{"_tag": "Low"}`, `{"_tag": "Due", "_0": 3}` |
| `Time` | milliseconds, or text in ISO 8601 | milliseconds |
| `Bytes` | — | Base64 text |

- An object with `_tag` is read as the form of `state`.
- The run does not start when a `value` does not fit the type. The message names the effect and the position: `effects.load[0].value does not fit the out= of "load": expected Int at [0].id`.
- An `HttpError` may leave out every field but `message`.
- An effect whose result is `Unit` needs no `value`.
- The `value` of `defaultEffect` stands for effects of several types, and one that does not fit is handed over as it is.

### `items` {#items}

Each item is an object of a `value` and an `after`, which counts from the item before it. `outcome` beside `items` ends the stream. Without it, the stream goes on.

```json
{
  "effects": {
    "ask": [
      {
        "items": [{ "value": { "text": "Ada " } }, { "value": { "text": "Lovelace" }, "after": 200 }],
        "outcome": "ok",
        "after": 200
      }
    ]
  },
  "steps": [
    { "do": { "click": "#ask" }, "expect": { "domIncludes": "Ada" } },
    { "do": { "wait": 500 }, "expect": { "domIncludes": "Ada Lovelace" } }
  ]
}
```

## 8.8.5 Time, Random Numbers and IDs {#environment}

A scenario can state what [`now`, `random()` and `T.fresh()`](../stdlib/functions.md) give.

| Key | Value |
|---|---|
| `time` | The time at which the app opens, as text in ISO 8601. The time stands still, and only `wait` moves it on |
| `random` | A list of what `random()` gives, in order. Each is a number from 0 up to, but not including, 1 |
| `fresh` | A list of the IDs that `fresh()` makes, in order |

With a `time`, `wait` takes no time. The timers, and the waits of `debounce`, `throttle`, `retry`, the `duration` of a `toast` and `after`, fall due in order.

```json
{
  "time": "2026-03-07T09:00:00Z",
  "steps": [
    { "expect": { "domIncludes": "due in 3 days" } },
    { "do": { "wait": 60000 }, "expect": { "state": { "times-polled": 1 } } },
    { "do": { "wait": 259200000 }, "expect": { "domIncludes": "overdue" } }
  ]
}
```

In an app with a `reducer` of `on=timer(60s)` and a deadline of 2026-03-10, the second step sees what the timer does after a minute, and the third what the page shows three days later.

- A `wait` can be up to 2147483647 milliseconds, about 24 days. Use several for a longer time.
- A step fails when `random()` or `fresh()` is called more times than the list has values.

## 8.8.6 `kumiki run` {#run}

`kumiki run` takes a program and a scenario file, and prints the result of each step.

```sh
kumiki run app.kumiki app.scenario.json
```

The output is:

```
[ok] step 0: fill #draft="Milk"
[FAIL] step 1 (add): click #add
    assert: DOM should include "Milk"

scenario FAILED
```

| Line | Meaning |
|---|---|
| `action failed` | The action [could not run](#refusal) |
| `error` | An error happened in the app |
| `assert` | An `expect` was not met |

The exit code is 1 when a step fails. An error as the app ends is reported in a last step named `dispose`.

| Option | Meaning |
|---|---|
| `--episode-log <file>` | Append what happened to a file as an [episode log](../runtime/episodes.md) |

`kumiki_run_scenario` of the [MCP server](../tools/mcp.md) also returns, for each step, the `slot` definitions that changed and the effects that were emitted. It leaves out a [`volatile`](../language/slots.md#modifiers) `slot`.
