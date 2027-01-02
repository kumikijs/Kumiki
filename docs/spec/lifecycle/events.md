# 7.1 App Events {#lifecycle-events}

This section defines the events that are neither something the user does nor the result of an effect. All of them go in `on=` of a [`reducer`](../language/reducers.md).

```kumiki
slot seconds : Int  = 0
slot paused  : Bool = false

reducer tick   on=timer(1s)    do= if paused then () else seconds := seconds + 1
reducer pause  on=app.hidden   do= paused := true
reducer resume on=app.visible  do= paused := false

tile Home = page(text(seconds.show + " seconds"))

app Clock
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

| Event | When it happens |
|---|---|
| [`app.start`](#app), [`app.stop`](#app-stop) | The app starts, the app ends |
| [`app.visible`, `app.hidden`](#visibility) | The tab is shown, the tab is hidden |
| [`app.online`, `app.offline`](#network) | The network is back, the network is lost |
| [`timer(duration)`](#timer) | At a fixed interval |
| [`tile.mount(Tile)`, `tile.unmount(Tile)`](#tile) | The `tile` appears on screen, the `tile` leaves the screen |
| [`app.error`](./errors.md#app-error) | Something panicked, such as a `reducer` |
| [`app.http-401`, `app.http-403`, `app.http-5xx`](../http/configuration.md#status-handlers) | The status of an HTTP response |

The events of moving between pages are in [Route events](../routing/events.md).

## 7.1.1 `app.start` {#app}

`app.start` happens once, as the app starts. The start goes in this order.

1. The effects in [`init`](../language/app.md#init) of the `app` are emitted.
2. The reducers on `app.start` run.
3. The reducers on [`route.enter`](../routing/events.md) of the first route run.
4. The screen is shown, and the reducers on `tile.mount` run.

The results of effects emitted in steps 1 and 2 arrive after step 4.

## 7.1.2 `app.stop` {#app-stop}

`app.stop` happens just before the page is closed or the app is [disposed](../runtime/embedding.md#dispose). Use it to write values that are not stored yet.

- An effect that the `reducer` emits begins at once, whatever its `policy`. Its result does not arrive.
- Only `storage.write` and `session.write` are sure to finish. An HTTP request may be cut off as the page closes.
- On a phone and the like, the app may end without this event. Store on [`app.hidden`](#visibility) as well.

## 7.1.3 `app.visible` and `app.hidden` {#visibility}

They happen when the page comes into view or goes out of view, as when the user switches tabs or minimizes the window.

## 7.1.4 `app.online` and `app.offline` {#network}

They happen when the browser finds that the network is connected or disconnected.

## 7.1.5 `timer` {#timer}

`timer(duration)` happens again and again at that interval from the start of the app. A duration is written [`500ms`, `5s` or `1m`](../language/effects.md#duration).

To stop it, give it a name with `name=`, and write the statement `stop-timer(name)` in a `reducer`.

```kumiki fragment
slot left : Int = 10

reducer count
    on=timer(1s, name=countdown)
    do= left := left - 1
        if left <= 0 then stop-timer(countdown) else ()

tile Left = text(left.show)
```

- A stopped timer does not run again until the app is opened again.
- Two timers cannot have the same name ([E0002](../errors/program.md#e0002)). `stop-timer` with a name that does not exist is [E0106](../errors/reducers.md#e0106).

## 7.1.6 `tile.mount` and `tile.unmount` {#tile}

`tile.mount(Tile)` happens when `Tile` appears on screen, and `tile.unmount(Tile)` when it leaves the screen.

```kumiki fragment
slot open  : Bool = false
slot draft : Text = ""

tile OpenBtn = button(text="Open")
tile Panel   = card(input(bind=draft, aria-label="Memo"))
tile Notes   = column(OpenBtn, when(open, Panel))

reducer toggle on=ui.click(OpenBtn)     do= open := not open
reducer clear  on=tile.unmount(Panel)   do= draft := ""
```

- When the same `tile` is shown several times, they happen only as the first appears and as the last leaves.
- When a `tile` that left appears again, `tile.mount` happens again.
- When several tiles appear together, the events go from the outside in, and in the order written among siblings.
- Only a `tile` that the program defines can be named.
- When reducers keep changing what is shown without an end, they are stopped after 20 rounds, and the reason is written to the console.
