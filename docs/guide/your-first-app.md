# Your First App

Build a counter from 0 to 5, one layer at a time. By the end it uses all 7 layers and keeps its number across a reload.

| Step | Layer | What it adds |
|---|---|---|
| [1](#slot) | `slot` | Remembers a number |
| [2](#reducer) | `reducer` | Counts up on a click |
| [3](#tile) | `tile` | Shows it on the screen |
| [4](#app-layer) | `app` | Runs in the browser |
| [5](#type) | `type` | Keeps the number between 0 and 5 |
| [6](#fn) | `fn` | Computes how many are left |
| [7](#effect) | `effect` | Saves the number and restores it |

Create a file named `counter.kumiki` and add to it step by step. Definitions can be in any order.

## 1. Declare the state: `slot` {#slot}

```kumiki fragment
slot count : Int = 0
```

This declares a state named `count`, an integer that starts at `0`. All of an app's state lives in slots.

## 2. Write the updates: `reducer` {#reducer}

```kumiki fragment
reducer inc   on=ui.click(IncBtn)   do= count := count + 1
reducer reset on=ui.click(ResetBtn) do= count := 0
```

`on=` is the event, and `do=` is the update it causes. `:=` writes to a slot. `IncBtn` and `ResetBtn` are the buttons you make next.

## 3. Assemble the screen: `tile` {#tile}

```kumiki fragment
tile IncBtn   = button(text="+1")
tile ResetBtn = button(text="Reset")
tile App      = column(
                  heading("Count: " + count.show),
                  row(IncBtn, ResetBtn) {gap: "sm"}) {pad: "lg", gap: "md"}
```

A `tile` is a part of the screen. `column` stacks its children and `row` puts them side by side. `count.show` turns the number into text. `{…}` holds the styling, such as spacing. When `count` changes, whatever shows it is updated.

## 4. Put it together: `app` {#app-layer}

```kumiki fragment
app Counter
    caps   = []
    routes = {"/" -> App}
    init   = []
```

| Field | What it holds |
|---|---|
| `caps` | The permissions the app uses, such as requests and storage. None yet |
| `routes` | The paths, and the `tile` each one shows |
| `init` | What to run at startup. Nothing yet |

The app now runs:

```sh
kumiki dev counter.kumiki
# → kumiki dev — http://localhost:5173/
```

Leave `kumiki dev` running, and each change below appears on the screen when you save.

## 5. Limit the value: `type` {#type}

So far `count` can grow without end. Make a type for the integers from 0 to 5, and give the slot that type:

```kumiki fragment
type Count = Int where between(0, 5)

slot count : Count = 0
```

A value outside the range can no longer be written. Pressing `+1` at 5 cancels the whole update of `inc` and logs the reason to the console. To show that the button does nothing there, disable it:

```kumiki fragment
tile IncBtn = button(text="+1", disabled=count == 5)
```

## 6. Extract a calculation: `fn` {#fn}

Write the text for how many are left as a function:

```kumiki fragment
fn message(n: Int) -> Text =
    if n == 5 then "Full!" else (5 - n).show + " to go"
```

The result of a `fn` depends only on its arguments. It cannot read a slot, so `App` passes `count` to it:

```kumiki fragment
tile App = column(
             heading("Count: " + count.show),
             text(message(count)),
             row(IncBtn, ResetBtn) {gap: "sm"}) {pad: "lg", gap: "md"}
```

## 7. Save it: `effect` {#effect}

Anything that reaches outside the app, such as the browser's storage, is declared as an `effect`. Make one to load and one to save:

```kumiki fragment
effect load cap=storage.read
            in=Unit
            out=Result(Option(Count), Text)
            map-request={key: "count", decode: Decoder.Json(Count)}
effect save cap=storage.write
            in=Count
            out=Result(Unit, Text)
            map-request={key: "count", value: $1}
```

| Field | What it holds |
|---|---|
| `cap` | The permission it needs |
| `in` / `out` | The type of the value it is given, and of the result it gives back |
| `map-request` | The actual request. `$1` is the value given as `in` |

A reducer does not run an effect itself. It asks for one with `emit`, and the result arrives as an event for another reducer: `load.ok` on success, `load.err` on failure.

```kumiki fragment
reducer loaded on=load.ok($saved, _) do= count := $saved.get-or(0)
reducer unread on=load.err($why, _)  do= count := 0
reducer inc    on=ui.click(IncBtn)   do= count := count + 1
                                         emit save(count)
reducer reset  on=ui.click(ResetBtn) do= count := 0
                                         emit save(count)
```

`$saved` is `None` when nothing has been saved yet, and `get-or(0)` makes that `0`. When the saved value does not fit `Count`, `load.err` arrives and the count starts at `0`.

Last, give the app the permissions and the startup effect:

```kumiki fragment
app Counter
    caps   = [storage.read, storage.write]
    routes = {"/" -> App}
    init   = [load()]
```

Using a permission that `caps` does not list is [E0301](../spec/errors.md#e0301-missing-capability). Count up, reload the page, and the number is still there.

## The finished code

::: details counter.kumiki
```kumiki
type Count = Int where between(0, 5)

slot count : Count = 0

effect load cap=storage.read
            in=Unit
            out=Result(Option(Count), Text)
            map-request={key: "count", decode: Decoder.Json(Count)}
effect save cap=storage.write
            in=Count
            out=Result(Unit, Text)
            map-request={key: "count", value: $1}

reducer loaded on=load.ok($saved, _) do= count := $saved.get-or(0)
reducer unread on=load.err($why, _)  do= count := 0
reducer inc    on=ui.click(IncBtn)   do= count := count + 1
                                         emit save(count)
reducer reset  on=ui.click(ResetBtn) do= count := 0
                                         emit save(count)

fn message(n: Int) -> Text =
    if n == 5 then "Full!" else (5 - n).show + " to go"

tile IncBtn   = button(text="+1", disabled=count == 5)
tile ResetBtn = button(text="Reset")
tile App      = column(
                  heading("Count: " + count.show),
                  text(message(count)),
                  row(IncBtn, ResetBtn) {gap: "sm"}) {pad: "lg", gap: "md"}

app Counter
    caps   = [storage.read, storage.write]
    routes = {"/" -> App}
    init   = [load()]
```
:::

## Check it and build it

```sh
kumiki check counter.kumiki
# → ok
kumiki smoke counter.kumiki
# → ok — mounted, rendered, 2 interaction(s), no runtime errors
kumiki build counter.kumiki ./out
```

`out/index.html` does not work when opened directly as a file. Open it through a web server, such as `npx serve out`.

## Next

- [Thinking in Kumiki](./thinking-in-kumiki.md) — why there are 7 layers, and what differs from React
- [Verifying an App](./verifying.md) — confirm with a scenario that this counter does what you expect
- [Showcase](../showcase.md) — complete apps, such as a to-do list, an issue tracker and a blog
