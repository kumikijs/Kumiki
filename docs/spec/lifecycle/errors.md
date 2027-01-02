# 7.2 Error Handling {#errors}

Kumiki has no expression that catches an exception. Each kind of failure is received in a place of its own.

| Failure | Where it is received |
|---|---|
| an `effect` failed | the [`.err` event](../language/effects.md#result) |
| a `reducer` panicked | [`app.error`](#app-error) |
| showing the screen panicked | [`error-boundary`](#error-boundary), or else [`route.error`](#route-error) |

## 7.2.1 Panics {#panic}

A panic is the failure of an expression that cannot be computed. These cause one.

| Cause | How to avoid it |
|---|---|
| `.get` on a `None` | use `.get-or` or `match` |
| `.get` on an `Err`, `.get-err` on an `Ok` | use `match` |
| `[ ]` at a position that a `List` does not have, or a key that a `Map` does not have | read an `Option` with `.get(…)` |
| a `match` none of whose branches fits | write a `_` branch |
| a call of [`panic(text)`](../stdlib/functions.md) | — |

When a `reducer` panics, every change it made to a `slot` is undone, and the effects it emitted are not sent. The app goes on running.

## 7.2.2 `app.error` {#app-error}

`app.error` is the event of a panic anywhere but in showing the screen, such as in a `reducer`. Its `$event` is a `PanicInfo`.

```kumiki
slot items   : List(Text) = []
slot problem : Text       = ""

tile FirstBtn = button(text="First item")

reducer pick  on=ui.click(FirstBtn) do= problem := items[0]
reducer alert on=app.error          do= problem := "Something went wrong: " + $event.message

tile Home = page(FirstBtn, text(problem))

app ErrorDemo
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

A `PanicInfo` is a record of these fields.

| Field | Type | Meaning |
|---|---|---|
| `message` | `Text` | Why it failed |
| `location` | `Text` | Where it failed, such as `reducer "pick"` |
| `category` | `Text` | The kind of failure (table below) |
| `episode-id` | `Option(Text)` | The id of the [episode](../runtime/episodes.md) that recorded it, or `None` when nothing did |
| `cause` | `Option(Text)` | The text of the error behind it |

| `category` | Meaning |
|---|---|
| `"reducer"` | while a `reducer` ran |
| `"tile-render"` | while the screen was shown. Only `error-boundary` and `route.error` receive it |
| `"effect"` | while an `effect` was emitted or its result was delivered |
| `"capability"` | a capability that is not in `caps` was used |
| `"route"` | while the route was chosen |
| `"hydrate"` | while a page made by the server was taken over |
| `"unknown"` | anything else |

A panic in a `reducer` on `app.error` does not cause another `app.error`. It is written to the console.

## 7.2.3 `error-boundary` {#error-boundary}

An `error-boundary` receives a panic that happens while a `tile` is shown, and shows another `tile` in its place.

```kumiki fragment
slot names : List(Text) = []

tile Fallback in=PanicInfo = card(heading("Cannot show this"), text($1.message))

tile Ranking
    error-boundary = Fallback
    = card(text("1st " + names[0]), text("2nd " + names[1]))

tile Dashboard = column(heading("Summary"), Ranking)
```

- It receives panics in `Ranking` and in every `tile` that `Ranking` calls. Above, `Fallback` shows in place of `Ranking`, and the heading "Summary" still shows.
- When several cover the same place, the nearest one receives the panic.
- The `tile` in place receives the `PanicInfo` as `$1`. To use `$1`, it declares `in=PanicInfo` ([E0220](../errors/tiles.md#e0220)).
- That `tile` cannot name itself as its `error-boundary` ([E0005](../errors/tiles.md#e0005)).
- A panic that is received causes no `route.error`.
- When a later render does not panic, the first `tile` shows again.

## 7.2.4 `route.error` {#route-error}

`route.error("pattern")` is the event of a panic while that route is shown, when no `error-boundary` receives it. Use it to move to another page.

```kumiki fragment
slot names : Map(Text, Text) = {}

tile Profile = page(heading(names[route.params.get-or("id", "")]))
tile People  = page(heading("People"))

reducer leave
    on=route.error("/people/:id")
    do= emit navigate-replace({path: "/people"})

app Directory
    caps   = [nav.replace]
    routes = {"/people" -> People, "/people/:id" -> Profile}
    init   = []
```

- Its `$event` is a `RouteErrorInfo`, a record of the fields of `PanicInfo` and `pattern: Text`, the pattern of the route. `$route` is the route that was shown.
- After the `reducer` runs, the screen is shown once more. When that panics too, the screen shows the error.
- Without a `reducer` on `route.error`, the screen shows the error.
