---
"@kumikijs/compiler": patch
---

`kumiki check` now reports a test whose `given.event` writes a `type` the reducer under test does not run on, or a `target` its trigger does not aim at, as E0716 `test-event-mismatch`

Neither field reaches the generated test: the runner applies the test's own reducer and
hands it the event's other fields. So `type: ui.click` in a test of an `on=app.error`
reducer, or `type: app.error` in a test of an `on=ui.click(AddBtn)` one, passed `check`
and passed its run, and went on passing when the trigger changed and the test did not:

```
before: (no diagnostic)
after:  error E0716 test-event-mismatch at 11:58: `type: ui.click` is not the event reducer "oops" runs on, `app.error`: write `type: app.error`, or leave `type` out
```

The event is the same when its head and name are. A tile or route event is also held to
the tile or pattern both name, and one written without its argument, `type: tile.mount`
or `type: route.enter`, is that event for any tile or pattern. The reducer is a
`reducer-test`'s target, or those a `property-test`'s invariant runs, and a `type` none
of them runs on is reported. `target`, with or without `type`, is held to the one
reducer that runs on the event: for a `ui.*` trigger the tile it aims at, any tile for
`on=ui.click(_)`, or a tile wired to run the reducer (`button(onClick=tap)`); for a
timer its `name=`, and a timer with no `name=` takes no `target`. A test of a reducer
the program does not have keeps E0102 alone. A `type`
already wrong on its own terms (an undefined effect or tile, or an outcome the effect
does not have) keeps its own error alone; a `target` naming an undefined tile keeps
E0105, and `type` is still compared with the trigger.
