# 10.2 Episodes {#episodes}

An **episode** is the record of everything that one event led to: the `reducer` that took it, the changes of the `slot` definitions, the effects that were emitted, their results, and the reducers that took those results. A log of episodes shows what happened in an app, and can be [run again](#replay).

## 10.2.1 Getting a Log {#log}

| How | Where the episodes go |
|---|---|
| [`kumiki run --episode-log <file>`](../testing/scenarios.md#run) | A file |
| [`kumiki dev --episode-log <file>`](./dev.md) | A file |
| [The panel of `kumiki dev`](./dev.md#panel) | The browser |
| [`createEpisodeLogger`](./embedding.md#episode-logger) | A function of the page that shows the app |

A file holds one episode per line, as JSON, in the order in which their events happened. Both commands append to the file when it exists. An app shown without one of these records nothing.

An episode ends when the effects it started have all ended. In a file, the episodes after it wait until then.

## 10.2.2 Fields {#fields}

The click of a `button` that counts up and saves the number is recorded like this. It is one line in a file.

```json
{
  "id": "ep_01MBA23SN2HAM8BAN7DAEAPNBA",
  "trigger": {"kind": "ui.click", "target": "AddBtn", "payload": {"$el": {"text": "+1"}, "$event": {"text": "+1"}}, "ts": 1798855321250},
  "steps": [
    {"kind": "reducer", "name": "add", "slot-diffs": [{"name": "count", "before": 0, "after": 1}], "emits": ["save"], "ts": 1798855321251},
    {"kind": "effect-start", "name": "save", "args": 1, "ts": 1798855321252},
    {"kind": "signal-update", "dirty-slots": ["count"], "binds-updated": [], "ts": 1798855321252},
    {"kind": "effect-end", "name": "save", "result": "ok", "value": null, "ts": 1798855321253}
  ],
  "status": "completed"
}
```

| Field | Value |
|---|---|
| `id` | The name of the episode. [`PanicInfo`](../lifecycle/errors.md#app-error) and `kumiki replay` use it |
| `trigger` | [The event](#trigger) |
| `steps` | [What happened](#steps), in order |
| `status` | `"completed"`, or `"panic"` when a [panic](../lifecycle/errors.md#panic) is among the steps |

A `ts` is a time, in milliseconds since 1970-01-01 UTC.

### `trigger` {#trigger}

| `kind` | Event | `target` |
|---|---|---|
| `ui.click`, `ui.submit` and the other [UI events](../stdlib/events.md) | What the user did, taken by a `reducer` | The name of the `tile` |
| `ui.input`, `ui.change` with a `bind` step | A change of a control with a [`bind`](../forms/binding.md) | The target of the `bind`, such as `draft.title` |
| `effect.ok`, `effect.err` | The result of an effect that no episode started, and the end of a [`Stream`](../http/streams.md) | The name of the `effect` |
| `effect.item` | An item of a [`Stream`](../http/streams.md) | The name of the `effect` |
| `timer` | A [`timer`](../lifecycle/events.md#timer) | The `name` of the timer |
| `lifecycle` | The other events of [the app](../lifecycle/events.md) and [the route](../routing/events.md) | The event, such as `app.start` |
| `ssr.hydrate` | The [rendering on a server](./ssr.md) | The path |

`payload` holds the [values of the event](../language/reducers.md#payload) that the `reducer` was given.

### `steps` {#steps}

| `kind` | What happened | Fields |
|---|---|---|
| `reducer` | A `reducer` ran | `name`, the changes `slot-diffs`, the emitted effects `emits`. `refused: true` when a [condition](../language/types.md#refinement) discarded the changes. `env-reads`, the values of `now`, `random()` and the like that it read, and the answers about [running requests](../language/effects.md#running) |
| `bind` | The user changed a control with a `bind` | `slot`, the place in it `path`, `value`, `slot-diffs`. Typing into one field is one step |
| `effect-start` | An effect started | `name`, the value it was given `args` |
| `effect-end` | The effect ended. That of a [`Stream`](../http/streams.md) is an episode of its own instead | `name`, `result` (`"ok"` or `"err"`), `value` |
| `effect-cancel` | The effect was [cancelled](../language/effects.md#cancel) | `targetId`. `released: false` when there was nothing to cancel |
| `effect-skip` | The [`policy`](../language/effects.md#policy) of an effect sent nothing for an `emit` | `name`, the value it was given `args`, and the `reason`: `"running"` (`skip-while-running`, `share`), `"fresh"` (`share`), `"once"` or `"throttle"` |
| `signal-update` | The page was [updated](./rendering.md) | The changed slots `dirty-slots`, the elements built anew `binds-updated` |
| `panic` | Something [panicked](../lifecycle/errors.md#panic) | `message`, `location`, `category`, `stack`. `handled: true` when an [`error-boundary`](../lifecycle/errors.md#error-boundary) received it |

Ignore a field or a `kind` that is not known. A later version may add one.

## 10.2.3 Values Not Recorded {#volatile}

A [`volatile`](../language/slots.md#modifiers) `slot` and its changes are not recorded. The same text in the `args` of an effect, in the `payload` of an event or in the result of an effect is replaced by `"[volatile]"`. So is the text typed into an `input` with `type="password"`. For a character typed in such a field, the `shift` and `alt` of `ui.key` are replaced as well.

Only a text that is exactly the same is replaced. A text made from it, such as `"Bearer " + token`, is recorded as it is. Pass the value of the `slot` itself to the effect, and build the header in its `map-request`.

## 10.2.4 `kumiki replay` {#replay}

`kumiki replay` runs the episodes of a log on a program, from the initial values of the `slot` definitions, and prints what happens. Nothing is shown on a page, and no effect is really executed.

```sh
kumiki replay app.kumiki --from-log log.jsonl --mock 'save: from-log'
```

It prints each episode, and the values of the `slot` definitions at the end.

```
episode ep_01MBA23SN2HAM8BAN7DAEAPNBA — ui.click on AddBtn
  [reducer] add  count: 0 -> 1
  [effect-start] save([1])
  [effect-end] save ok = null
  [signal-update] dirty=[count]
final slots: {"count":1}

1 episode(s) replayed
```

| Argument | Meaning |
|---|---|
| `<episode-id>` | Run only this episode |
| `--from-log <path>` | The log. Required |
| `--mock '<effect>: <result>'` | The result of an effect. Can be given many times |
| `--until-step <n>` | Stop after this many steps, counted over all episodes |

| Result in `--mock` | Meaning |
|---|---|
| `from-log` | The result in the log |
| `ignore` | No result. The same as not giving the effect |
| `ok(<json>)`, `err(<json>)` | This result, every time. The value is JSON, such as `ok({"id": "u1"})` |

- The `<effect>` of a `--mock` is an effect of the program or a [standard effect](../stdlib/effects.md). With any other name nothing is replayed: the command names the nearest effect and exits with code 2. An effect that no step of the replay started is accepted, and the command says so after the values of the `slot` definitions.
- `now`, `random()` and the other values that a `reducer` read from outside are those of the log.
- Each episode runs to its end, including the results of its effects, before the next one starts. When a result came after a later event in the recorded run, the order differs from that run.
- The exit code is 1 when something panics, when an effect fails without a `reducer` that takes its `.err`, or when an episode names a `reducer` or a `slot` that the program does not have.

To keep checking a log, write an [`episode-test`](../testing/episode-test.md).
