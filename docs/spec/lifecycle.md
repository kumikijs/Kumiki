# Lifecycle, Error Boundaries, and Suspense

When the runtime hands a reducer control — startup, route changes, timers — and what the app does when something fails. [§7.1](#_7-1-list-of-lifecycle-events) lists every event you can react to; [§7.3](#_7-3-error-boundaries-per-tile) onward covers failure: per-tile boundaries, loading states, and the 404 page.

## 7.1 List of Lifecycle Events

| Event | Timing |
|---|---|
| `app.start` | Immediately after app startup (when initial slot values are fixed and the runtime is mounted) |
| `app.stop` | Just before app termination: the browser or the tab closes, or the app is disposed |
| `app.error` | When an uncaught error occurs |
| `app.http-401` | When an HTTP 401 is received (arrives via `app.http.on-401`) |
| `app.http-403` | Same, for 403 |
| `app.http-5xx` | Same, for 5xx |
| `app.visible` | When the tab becomes visible |
| `app.hidden` | When the tab becomes hidden |
| `app.online` | Network restored |
| `app.offline` | Network disconnected |
| `route.enter(pattern)` | Immediately after entering a route |
| `route.leave(pattern)` | Just before leaving a route |
| `route.error(pattern)` | An error during the tile rendering of that route |
| `tile.mount(name)` | A tile named `name` comes on screen ([§7.1.6](#_7-1-6-tile-mount-tile-unmount)) |
| `tile.unmount(name)` | A tile named `name` leaves the screen ([§7.1.6](#_7-1-6-tile-mount-tile-unmount)) |
| `timer(duration)` | Repeats at the specified interval |

### 7.1.1 app.start

Fires exactly once at app startup. It arrives **after** the effect list declared in `app.init = [...]` has been emitted.

```kumiki fragment
reducer boot
    on=app.start
    do= emit loadSession()
        emit loadTodos()
        emit identify(currentUser())
```

Effects emitted inside the `app.start` reducer are **passed synchronously to the dispatcher** (as the reducer's return value). The dispatcher checks capabilities and executes them according to policy.

The `route.enter` of the first route follows in the same turn, before any of these effects has answered, a `storage.read` included. So a guard on it cannot act on what they load: [Routing §3.5.1](./routing.md#_3-5-1-enter-guard) says what it can know.

### 7.1.2 app.stop

The timing at which the browser fires `beforeunload`, and the first step of disposing the app ([Runtime §10.4.7](./runtime.md#_10-4-7-dispose)), such as by a component that unmounts or a custom element that is taken out of the page. A host often disposes its app because the page is closing: the dispose does not run them again then, unless a slot has changed since `beforeunload`. A close the user calls off leaves the page open, and an `app.stop` that saves then saves what was written after it. An app that is being disposed gets no `.ok` or `.err` of what these reducers emit, and no control they show with `auto-focus` takes the focus from the page. What they emit launches at once, whatever the `policy=` of the effect ([Runtime §10.4.3](./runtime.md#_10-4-3-policy-handling)), and a storage write that a `debounce` or a `queue` still held back launches before they run. So an effect that saves needs no second one without the policy, and a key that these reducers write or remove is left as they leave it. Only processing that completes in a short time can be executed (browser specification): a request to a server may be cut off as the page closes.

```kumiki fragment
reducer cleanup
    on=app.stop
    do= emit persist(todos)         # only a write to the browser's storage is sure to be done
```

### 7.1.3 app.visible / app.hidden

Corresponds to the `visibilitychange` event. When you want to pause state on tab switching:

```kumiki fragment
reducer pause on=app.hidden  do= timerPaused := true
reducer resume on=app.visible do= timerPaused := false
                                 emit syncFromServer()
```

### 7.1.4 app.online / app.offline

```kumiki fragment
reducer onlineSync   on=app.online   do= emit retryQueued()
reducer showOffline  on=app.offline  do= emit toast({kind: "warn", text: "Offline"})
```

### 7.1.5 timer

```kumiki fragment
reducer poll
    on=timer(5s)
    do= emit fetchUpdates()
```

`timer(d)` fires repeatedly at intervals of `d` from the app's mount time. The runtime implementation is `setInterval`-based and is automatically cleared on the `app`'s `dispose`.

**duration literals**: can be written as an integer + unit (`ms` / `s` / `m`), as in `1ms`, `500ms`, `1s`, `30s`, `5m`.

#### Named timers and `stop-timer`

A timer can be given a name so that a reducer can stop it explicitly:

```kumiki fragment
slot remaining : Int = 10

reducer tick on=timer(1s, name=countdown) do= remaining := remaining - 1
reducer stop on=ui.click(StopBtn)         do= stop-timer(countdown)
```

- `timer(d, name=N)` registers the interval under the identifier `N`. Timer names share a single namespace and must be unique across the app (a duplicate is [E0002](./errors.md#e0002-duplicate-timer-name)).
- `stop-timer(N)` is a reducer statement that clears the interval named `N`; after it runs, that timer fires no more. Referencing an undeclared timer name is a compile error ([E0106](./errors.md#e0106-undef-timer)).
- `stop-timer` is purely a control statement — it neither reads nor writes a slot nor emits an effect, so the reducer stays pure. The runtime clears the interval when it applies the reducer's result.
- A stopped timer is **not** restarted automatically; it starts again only on remount. On `app` dispose, all timers (running or stopped) are cleared.

```kumiki fragment
reducer tick on=timer(1s)   do= elapsed := elapsed + 1
reducer poll on=timer(30s)  do= emit fetchUpdates()
reducer fast on=timer(100ms) do= emit syncCursor()
```

### 7.1.6 tile.mount / tile.unmount

The timing at which a specific tile comes on screen / leaves the screen — every time, not only the first: a tile that leaves and comes back fires `tile.mount` again.

```kumiki fragment
reducer trackPageView
    on=tile.mount(SettingsPage)
    do= emit track({event: "settings_view", props: {}})
```

To target several tiles, declare one reducer per tile, each with its own name. A reducer name can be declared only once: a second `reducer` with the same name is [E0007](./errors.md#e0007-duplicate-definition), whatever its trigger.

```kumiki
slot seen : Text = ""

tile Profile  = text("Profile")
tile Settings = text("Settings")
tile Account  = page(Settings, Profile, text("seen: " + seen))

reducer seeProfile  on=tile.mount(Profile)  do= seen := seen + "Profile "
reducer seeSettings on=tile.mount(Settings) do= seen := seen + "Settings "
reducer seeAccount  on=tile.mount(Account)  do= seen := seen + "Account "

app TileMountSeveralTiles
  caps   = []
  routes = {"/" -> Account, "/404" -> Account}
  init   = []
```

Each reducer fires when its tile mounts: rendering `Account` runs `seeAccount`, `seeSettings` and then `seeProfile`, once each. When several tiles mount in the same render, their reducers fire in tree order — an enclosing tile before the tiles inside it, siblings first to last — whatever order the reducers are written in. A tile rendered more than once in that render is one tile and fires once. Several `tile.mount` reducers on one tile all match that tile's one mount event, so they fire in definition order ([§1.6.4](./language.md#_1-6-4-invariants) Invariant 3).

`tile.mount` and `tile.unmount` fire for the tile wherever it renders, whatever the case of its name: a lower-cased tile written bare as a container's child — `column(leaf)`, which names the tile `leaf` ([§1.7.1](./language.md#_1-7-1-syntax)) — fires `tile.mount(leaf)` and `tile.unmount(leaf)` as `column(Leaf)` fires them for `Leaf`.

Both events count per tile name, not per instance. `tile.mount(X)` fires when an `X` appears while no `X` is on screen, and `tile.unmount(X)` when the last `X` on screen leaves. A second `X` appearing beside the first fires nothing, and neither does one of two leaving.

A reducer these events run renders its writes at once, and that render fires the `tile.mount` and `tile.unmount` events its own changes owe before the render that fired the event fires its next one. The rest of what that render owes stays with it, so the reducers on one event all run before those of any tile that render still owes. A tile a reducer shows therefore fires `tile.mount` ahead of the tiles that render still owes, even ones before it in the tree: when `A`'s `tile.mount` reducer shows `C` while `B`'s `tile.mount` is still owed, they fire in the order `A`, `C`, `B`. This is an exception to the tree order above. An event fires only while the newest render still owes it. A tile's `tile.mount` fires only when the tile is still on screen as its turn comes, and its `tile.unmount` only when the tile is still gone and its `tile.mount` has fired. So a tile hidden before its `tile.mount` fired fires neither event, and a tile shown again before its owed `tile.unmount` fired fires nothing and stays mounted. A tile its own `tile.mount` reducer hides fires `tile.unmount` in that reducer's render, and one its own `tile.unmount` reducer shows again fires `tile.mount` again. The tiles that leave in one render fire `tile.unmount` in the tree order they had in the render before it.

An `error-boundary` fallback ([§7.3](#_7-3-error-boundaries-per-tile)) is a tile on screen like any other, wherever the tile that declares it renders. `tile.mount(<fallback>)` fires when the boundary shows it, and `tile.unmount(<fallback>)` fires when it leaves: the declaring tile renders again without panicking, or the declaring tile itself leaves. By the per-name rule above, a fallback that two boundaries show at once leaves only when neither shows it. A fallback that re-renders with the panic still there has not appeared again, and fires nothing. The fallback renders in place of the declaring tile's body, so while it stands in, neither the declaring tile nor any tile under it fires `tile.mount`. When a mounted declaring tile starts panicking, it and the tiles under it fire `tile.unmount`.

A tile whose whole body is another user tile — `tile Outer = Inner` — renders one tree that is all of both, so both are on screen: `tile.mount(Outer)` and `tile.mount(Inner)` both fire, `Outer`'s first, and when that tree leaves, both `tile.unmount`s fire in the same order. The same holds at any depth (`tile A = B` with `tile B = C` fires for `A`, `B` and `C`, in that order), for a body that is a `for`, `when` or `match` whose rows or branch are another user tile, and wherever the outer tile renders: at a call site, as a route or `sub-routes` target, or as an `error-boundary` fallback. By the per-name rule above, an `Inner` also shown on its own stays mounted while either remains. When `Inner` declares an `error-boundary` and shows its fallback, the tree is all of `Outer` and the fallback instead: those two fire, and `Inner` does not.

A render runs every `tile.mount` and `tile.unmount` reducer it owes, even when one of them throws past its body, such as in the dispatch of what it emitted or as a host's episode logger records it: those tiles have already appeared or left, so a reducer skipped then would never run. A panic inside a body is reported as in any reducer ([§7.2.3](#_7-2-3-the-app-error-reducer)). What threw past a body is handed on once they have all run, as the steps after a committed batch hand on theirs ([runtime.md](./runtime.md#what-follows-a-committed-batch)): when a reducer's batch started the render, to that render's step, which hands each throw on in turn; when it is the first render of a mount, out of `mount`, as the one throw or as one `AggregateError` holding each in the order the reducers ran; and from any other render, such as one a bind write, a navigation or the built-in `navigate` effect starts, to whatever started that render. A `mount` that throws hands back no handle, so it leaves nothing of the app running. A throw before the app starts, such as a `hydrate` refused for lacking its `bootstrapEpisode` or a throw from a builtin installer the host passed, leaves the target as it was, not registered as the app's host. A throw once it has started, from an `app.start` reducer or the first route's `route.enter` as much as a `tile.mount` of the first render, disposes the app before it leaves `mount`, as disposing its last view disposes it ([runtime.md](./runtime.md#_10-4-7-dispose)): its timers stop, its event listeners and the router's come off, every request it emitted is cancelled and delivers nothing, and the target is emptied, served markup included, and un-registered. Mounting the shape again runs `app.init`, `app.start`, its timers and its router again; its slots keep what the failed mount wrote ([runtime.md](./runtime.md#_10-9-runtime-api-for-embedding)). What the mount threw is what reaches its caller; each throw while the app is disposed, such as a logger hook's as each request is cancelled, is reported to the console instead, and the rest of the disposing still runs. Several reducers on one `tile.mount`, `tile.unmount` or `app.*` event behave alike: one that throws past its body, on `app.start` or `app.online` say, does not keep the next one on that event from running.

The reducers on one `route.enter` or `route.leave` event behave alike too, and a move whose reducers threw is still held or made before what they threw is handed on ([Routing §3.4](./routing.md#_3-4-route-lifecycle)).

A `tile.mount` or `tile.unmount` reducer renders at once, and that render fires the events its changes owe inside the reducer that started it. A chain of them that never settles is stopped, as a redirect chain that never reaches a page is ([Routing §3.10](./routing.md#_3-10-redirects-static)). The plainest case is a tile whose `tile.mount` reducer hides it and whose `tile.unmount` reducer shows it again. Once these reducers have started 20 renders in a row, each inside the one before it, the 20th render runs none of the `tile.mount` and `tile.unmount` reducers it owes. Each event it skips is reported on `console.error`, naming in order the events whose reducers started the renders, then the skipped one:

> `[kumiki] tile.mount and tile.unmount reducers would start more than 20 renders in a row: tile.mount(Flicker) -> tile.unmount(Flicker) -> … -> tile.mount(Flicker) — stopped, tile.mount(Flicker) not run`

Until the chain has unwound, that is until the reducers of the event that began it have returned, no other render runs a `tile.mount` or `tile.unmount` reducer either, and the events those renders skip are not reported. The reducers already running still finish. So when an event of the chain has several reducers, each of them runs once rather than starting a chain of its own: with two reducers on each event, the 20 events run 40 reducers and report once. These are the only renders that skip a reducer they owe.

The page keeps the last render the chain made. A tile a skipping render put on screen counts as mounted and one it took off counts as unmounted, although their reducers did not run. A later render therefore fires `tile.unmount` for such a tile when it leaves, and nothing while it stays. The stop is not a panic: the app stays mounted, `app.error` does not fire, and the episode records no `panic` step. The count is of renders in a row, not of reducers. When 25 tiles mount in one render, their `tile.mount` reducers each start a render, but none of those renders runs inside another. A chain that settles within 20 renders runs every reducer it owes, and a chain that begins after one was stopped gets its own 20 renders.

---

## 7.2 Error Handling

Kumiki **does not permit try/catch**. Errors are handled via the following routes:

### 7.2.1 Expected Errors

Expressed via the `Result(T, E)` type. When an effect's return value is `Result.Err`, it is delivered to the `effect-name.err($e, $k)` reducer.

### 7.2.2 Unexpected Errors (panic)

- `Option.get` returned None inside a reducer
- An index `xs[i]`, read or written, named no element of a `List` (past the end, or negative)
- A read `m[k]` named a key the `Map` does not hold
- `Result.get` was an Err
- A `match` used as a value had no arm for its scrutinee's value ([Language §1.9](./language.md#_1-9-expression-language))
- An explicit call to `panic(msg)`

These are exceptions called **panics**. A panic is recorded in the episode log, and the current reducer is interrupted. `slot` changes are **transactionally rolled back**.

### 7.2.3 The app.error reducer

```kumiki fragment
slot lastError : Option(PanicInfo) = None

reducer onPanic
    on=app.error
    do= lastError := Some($event)
        emit log({level: "error", message: $event.message, data: {}})
        emit toast({kind: "error", text: "Something went wrong"})
```

An `app.error` reducer is told about each failure once. A failure of its own, a panic in its body or a throw past it such as in the dispatch of what it emitted, is reported to `console.error` and as a `panic` step under `category: "reducer"` with its own `location` (`reducer "onPanic"`), and is not told to `app.error` again. When several of its steps throw, each is reported this way ([runtime.md](./runtime.md#what-follows-a-committed-batch)). The other `app.error` reducers still run, and so does whatever reported the failure they were told about: the effect's other reducers on a result, for one ([runtime.md §10.4.5](./runtime.md#_10-4-5-delivery-of-results)).

The `PanicInfo` type, which the [standard library provides](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library) — a program names it and does not declare it ([E0231](./errors.md#e0231-reserved-type-name)):

```kumiki fragment
type PanicInfo = {
    message: Text,
    location: Text,         # e.g. `reducer "foo"` or `render`
    episode-id: Option(Text),
    cause: Option(Text),
    category: Text          # "reducer" / "effect" / "capability" / "tile-render" / "hydrate" / "route" / "unknown"
}
```

`category` names where in the runtime the failure was intercepted. The reducer / tile-render / hydrate paths emit their own category today. Two values name an emit the dispatcher refused, which nothing threw: `effect` one it could not run, because no effect in `app.effects` has its name ([runtime.md §10.4.1](./runtime.md#_10-4-1-acceptance)), and `capability` one the capability check refused ([runtime.md §10.4.2](./runtime.md#_10-4-2-capability-check)). `effect` also names a throw while an effect's result was being delivered, past the body of a reducer it ran, such as in the dispatch of what that reducer emitted, a throw past a request's launch outside those reducers, such as in a host's episode logger recording the request ([runtime.md §10.4.5](./runtime.md#_10-4-5-delivery-of-results)), and, reported the same way, a throw in the `latest-per-key` key of an `app.init` entry, which the mount reads as it dispatches the entry ([HTTP §6.4](./http.md#_6-4-cancellation)). It names a panic in that entry's arguments too, which are computed as the app object is built and reported where the entry would be dispatched ([Language §1.12.1](./language.md#_1-12-1-when-init-arguments-are-evaluated)). In each case its `location` names the effect, as in `effect "loadNote"`. After a delivery throw the request it answered gets no further result, after a launch throw it may get none at all, and after a throw in an `app.init` entry's key or arguments it does not run. `unknown` is a reserved value so app code can exhaustive-match without a fallthrough as future callsites are wired in.

`episode-id` names the episode the panic happened in ([runtime.md §10.5](./runtime.md#_10-5-episode-loop)) — the join between a panic a user saw and what `kumiki replay` / `kumiki_episode_tail` read back. It is `Option(Text)` because an episode is not always open: a host that attached no episode logger has none to name, and `None` is the answer for that. The same is true of a panic raised outside any dispatch — a render panic caught on the first paint, or a throw in the key or arguments of an `app.init` entry — unless the host's episode logger has an episode open at that moment, such as one another app sharing that logger opened: that episode then gets the `panic` step, and `episode-id` names it.

`cause` is the **nearest** `Error.cause` message when the throw carried one, and `None` otherwise. A cause whose message is empty is `None` too: through `.get-or`, a `Some("")` would put a blank where a reason should be, which reads as a reason that is blank rather than as no reason. The chain behind it, and the stack with it, stay in the episode log — `episode-id` is how to reach them.

Every field is supplied on every path a panic reaches a program: an `app.error` reducer, a `route.error` reducer, and an `error-boundary` fallback are handed the same record, built once — `route.error` carries on top of it the `pattern` the reducer names ([Routing §3.4](./routing.md#_3-4-route-lifecycle)), and nothing else differs. The episode `episode-id` names is the one the panic was recorded on, on all three paths, so following the id leads to the `panic` step for it. That includes a panic a boundary caught: it is handled, so it reaches neither the console the verification tiers watch nor `app.error`, but it is still recorded, as a `tile-render` step whose `location` is the one its fallback is handed and which carries `handled: true` ([§7.3](#_7-3-error-boundaries-per-tile), [runtime.md §10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)). A step is recorded on every render that catches, and nothing is deduplicated: a dispatch whose render runs more than once — over several mounted views, say — records one for each. `episode-id` is `None` wherever there is no open episode to name, and nothing is recorded there either. On the boundary path that includes a render no dispatch is inside, such as the one `mount` ends with — except where that render ends hydration: a fallback it rebuilds names the bootstrap episode, as the served one does, and records nothing ([runtime.md §10.6.2](./runtime.md#_10-6-2-hydration)). On the server the render runs inside the bootstrap episode ([runtime.md §10.5.1.1](./runtime.md#_10-5-1-1-bootstrap-episode-ssr-hydration)), so a fallback served by `renderToString` names it. The `location` example in older revisions of this spec used a `"reducer:foo:line:42"` shape; the runtime emits `reducer "foo"` / `render`.

The dev-tooling fields `stack` (JS `Error.stack`) and the machine-readable `Error.cause` chain are captured in the episode log (`docs/spec/runtime.md` [§10.5.1](./runtime.md#_10-5-1-structure-of-an-episode)) but are deliberately **not** exposed on the user-facing `$event` — leaking raw stacks to production UI would be a footgun. Use `kumiki replay` / `kumiki_episode_tail` to inspect them.

The checker types `$event` from the standard library's definitions: in an `app.error` reducer it is a `PanicInfo`, and in a `route.error(<pattern>)` reducer a `RouteErrorInfo`, the same fields with `pattern: Text` added ([Standard Library §2.1.3](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library)). A field it does not have — a misspelling, `stack`, or `pattern` in an `app.error` reducer — is [E0108](./errors.md#e0108-undef-member), and a field written into a slot of another type is [E0201](./errors.md#e0201-type-mismatch). A `RouteErrorInfo` is not a `PanicInfo` — a record type matches only its own field set — so a slot that keeps an `app.error` panic whole is an `Option(PanicInfo)`, and one that keeps a `route.error` panic whole is an `Option(RouteErrorInfo)`.

---

## 7.3 Error Boundaries (per tile)

Capture rendering errors under a specific tile and show a fallback:

```kumiki fragment
tile UserPage
    error-boundary = ErrorFallback
    = page(
        UserHeader,
        UserStats,
        UserActivity)

tile ErrorFallback
    in=PanicInfo
    = column(
        heading("Something went wrong"),
        text($1.message) {color: "danger"},
        button(text="Retry", onClick=retryUserPage))
```

When you write `error-boundary = X` in a tile definition, a panic during rendering under that tile calls the X tile with `in=PanicInfo` and shows the fallback.

So a fallback that reads `$1` must declare `in=PanicInfo` (or a type `PanicInfo` is assignable to, such as an alias of it). Its `$1` is the panic whatever it declares, so one that declares another `in=`, or reads `$1` without declaring one, is [E0220](./errors.md#e0220-boundary-fallback-input), reported at the `error-boundary` clause. A fallback that never reads `$1` may declare no `in=`, which lets the same tile also be a route or `sub-routes` target.

The boundary belongs to the **tile**, not to the place it was written: it holds wherever that tile renders, including where a route names it as its target, where a `sub-routes` entry does, and where it renders as another tile's fallback. Nor does the case of its name matter: a lower-cased tile written bare as a container's child — `column(leaf)`, which names the tile `leaf` ([§1.7.1](./language.md#_1-7-1-syntax)) — renders under its boundary as `column(Leaf)` renders `Leaf`.

So a fallback that declares an `error-boundary` of its own is covered by it. A panic while rendering the fallback shows the fallback's own fallback in its place, and so on along the chain; that boundary is nearer than any around the tile that declared the first one, so it wins. The fallback's own fallback is given the fallback's panic, and its `location` names the fallback that panicked, also where the tile that declared the first boundary is a route target. A fallback with no boundary of its own leaves its panic to the boundaries around that tile, and to the built-in top-level display when there are none. A chain that comes back to a tile already on it — a fallback that names itself (`tile Oops in=PanicInfo error-boundary=Oops`), or two that name each other — has no end, and is [E0005](./errors.md#e0005-tile-cycle), reported at the `error-boundary` clause.

It covers everything that renders **under** the tile, and a child a `sub-routes` entry injects into the tile's `route-outlet` ([Routing §3.6](./routing.md#_3-6-nested-routes)) is under it: a boundary declared on the shell is one fallback for the whole section, children included. The **nearest** boundary wins — a child that declares its own shows its own fallback inside the outlet, and the shell stays up. Where the outlet is in a tile the shell renders, that tile's boundary does not cover the child: the child is filled into the outlet after that tile has rendered, so a panic in the child is caught as though the outlet were in the shell's own body. In the fallback's `PanicInfo`, `location` names the **route target** a panic escaped before a boundary caught it (the outlet child in particular), and the tile that declares the boundary otherwise. A tile the target renders inside its own body is not distinguished from the target.

What it takes is a **panic** — the controlled signal [§7.2.2](#_7-2-2-unexpected-errors-panic) defines. The fallback receives the whole of `PanicInfo`, the same payload [§7.2.3](#_7-2-3-the-app-error-reducer)'s `app.error` reducer is given, built by the same code so the two cannot drift. A panic the boundary caught is handled — it is not reported to the console and does not fire `app.error` — and recorded when an episode is open around the render: its `episode-id` then names the episode that holds its `panic` step, which says `handled: true`. Otherwise it is `None`, except in the render that ends hydration, where it names the bootstrap episode ([§7.2.3](#_7-2-3-the-app-error-reducer)). Anything else that reaches a boundary is a defect in the generated code or in the runtime rather than a program error, and is re-raised for the top-level display: a fallback that absorbed one would replace a failure with a rendered page, and `smoke` / `scenario` verify through the error channel, so nothing would be left to see.

> **Implementation status.** The live runtime implements the panic model of [Error Handling](#_7-2-error-handling): a panic during a reducer dispatch rolls back that episode's `slot` changes (no partial writes), is surfaced to the verification tiers (`smoke` / scenario), and fires the `app.error` reducer ([The app.error reducer](#_7-2-3-the-app-error-reducer)) with `PanicInfo` as `$event`. A panic during rendering is caught by the nearest enclosing `error-boundary`, which includes a route target's boundary and, for a child in a `sub-routes` parent's `route-outlet`, the parent's. A render panic with **no** boundary above it falls back to a built-in top-level panic display instead of escaping the event handler uncaught. `panic(message)` and the polymorphic `.get` (which panics on `None` / `Err`, consistent with `.get-err`) raise this same controlled signal.

---

## 7.4 Suspense (loading display)

When you want to show a loading display while awaiting the result of an async effect. Kumiki recommends **explicitly using the `LoadResult(T)` type**:

```kumiki fragment
type LoadResult(T) = Idle | Loading | Loaded(T) | Failed(HttpError)

slot user : LoadResult(User) = Idle

tile UserView = match user with
                  | Idle      -> button(text="Load", onClick=fetchUser)
                  | Loading   -> spinner() {size: "lg"}
                  | Loaded(u) -> UserCard(u)
                  | Failed(e) -> ErrorView(e)
```

There is no dedicated `<Suspense>` mechanism (to avoid the React problem of "it's hard to track what suspends from where").

### 7.4.1 The match Expression

```
match-expr ::= 'match' expr 'with' match-arm+
match-arm  ::= '|' pattern '->' expr
pattern    ::= identifier                              ; variant name
             | identifier '(' bind (',' bind)* ')'     ; variant + binding
             | '_'                                     ; wildcard
bind       ::= identifier
```

Network code is almost always written with `match`. This is the canonical pattern for loading/error in Kumiki.

---

## 7.5 404 and error Pages

### 7.5.1 404

A path no route matches shows the page at `/404`, which is a route like any other: its `route.enter` runs, and `route.path` stays the path that was asked for, as the URL does. An app that declares no `/404` shows a built-in page ([Routing §3.1.3](./routing.md#_3-1-3-404-is-reserved)); a page of its own is a tile routed there:

```kumiki fragment
tile NotFound = page(
                  heading("404"),
                  text("Page not found"),
                  link(to="/") {text: "Home"})
```

### 7.5.2 Per-Route Error Fallback

```kumiki fragment
reducer onRouteErr
    on=route.error("/todos/:id")
    do= toastError := Some("Failed to load todo")
        emit navigate-replace({path: "/todos", params: {}, query: {}})
```

A render that panics with no boundary to catch it fires the `route.error` reducers once — those on every pattern the route being shown is matched under, the parent's before its sub-route's ([Routing §3.4](./routing.md#_3-4-route-lifecycle)). Their writes do not start a render of their own — the page they would render is the one that just panicked — so after they return the runtime renders once more, and that render is where their writes, a navigation included, take effect. If it panics too, the built-in panic display is shown and `route.error` is not fired again for it. A failure of a `route.error` reducer's own, a panic in its body or a throw past it such as in the dispatch of what it emitted, is reported as a panic in any reducer's body is: to `console.error`, as a `panic` step under `category: "reducer"` with its own `location` (`reducer "onRouteErr"`), and to `app.error` ([§7.2.3](#_7-2-3-the-app-error-reducer)). The `route.error` reducers after it still run.

---

## 7.6 Confirmation Dialogs

Kumiki **provides the equivalent of `window.confirm` as an effect**:

```kumiki snippet
effect confirm cap=notification.show
               in={title: Text, message: Text, onYes: ReducerRef, onNo: ReducerRef}
               out=Unit

reducer askDelete
    on=ui.click(DeleteBtn)
    do= emit confirm({
            title: "Delete?",
            message: "This action cannot be undone",
            onYes: doDelete,
            onNo:  noop
        })

reducer doDelete on=ui.click(_) do= ...     # Note: in practice it's cleaner to create a separately named reducer
reducer noop     on=ui.click(_) do= ()
```

`confirm` is a [standard effect](./stdlib.md#_2-6-standard-effects): the `effect` line is its signature, and a program emits it without declaring it ([E0234](./errors.md#e0234-reserved-effect-name)).

In the runtime implementation, this is rendered as a **modal dialog tile** (not the native `confirm`). This keeps the UI style consistent and makes testing easier.

The dialog is always the runtime's own. A host provider registered for `notification.show` replaces the toast ([§7.7](#_7-7-toasts)) and is never handed a `confirm`, because the answer is delivered by dispatching `onYes` or `onNo`, which a provider's `EffectResult` cannot do ([Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)). Emitted from a `route.leave` guard, the dialog holds the move until it is answered or another navigation replaces it, and a `confirm` that opens no dialog, such as one the capability check refuses, holds nothing, nor does a dialog that opens after a navigation the guards emitted has replaced the move, or one another reducer opens while the guards run ([Routing §3.5.2](./routing.md#_3-5-2-leave-guard)). A dialog still open when the `app` is disposed closes unanswered: neither `onYes` nor `onNo` is dispatched.

---

## 7.7 Toasts

```kumiki fragment
effect toast cap=notification.show
             in={kind: Text, text: Text, duration: Option(Duration)}
             out=Unit

reducer notifySave
    on=persist.ok(_, _)
    do= emit toast({kind: "success", text: "Saved", duration: Some(Duration.s(3))})
```

`toast` is a standard effect as well: the `effect` line is its signature, and a program emits it without declaring it.

`kind` is one of `info` / `success` / `warn` / `error`, and reaches the DOM as `data-level` — the runtime attaches no appearance to it. If `duration` is unspecified, the default per kind applies (info 3s, success 3s, warn 5s, error 0 = stays until dismissed); `Some(Duration.ms(0))` asks for the same thing explicitly. A `duration` past 2147483647 ms, about 24.8 days, is that long. A toast still up when the `app` that showed it is disposed goes with it, and so does its timer; a toast another app on the page showed stays for its own time.

The `toast` effect keeps one stack at the bottom-right of the screen: an element of its own in `<body>`, not a tile and apart from the `toast` tile, that comes with the first banner and goes with the last. Toasts shown at the same time are stacked, never drawn over one another: the newest sits nearest the corner, and when one leaves, the others close the gap. The stack takes no pointer itself, so the page under the gaps between banners can still be clicked.

Every toast the runtime draws can be dismissed, whatever its duration: by its dismiss button, whose accessible name is "Dismiss", or by Escape while that button has focus. Escape pressed anywhere else is left to the page, so a toast never takes it from the app's own key handlers or from a dialog, and the press that dismisses a toast goes no further. When the toast that leaves, dismissed or timed out, held focus, focus moves before the banner goes: to the toast that takes its place — the one below it, or the one above when it was the newest — or, when no toast does, back to the element that had focus before it moved into the toasts. Focus falls to the page only when that element is no longer on the page, or focus came into the toasts from nowhere.

---

## 7.8 Minimal Accessibility Conventions

| Convention | Application |
|---|---|
| `button` must always have `text` or `aria-label` | [E0701](./errors.md#e0701-a11y-button), under `--strict-a11y` |
| `image` must always have `alt` | [E0702](./errors.md#e0702-a11y-image), under `--strict-a11y` |
| `link` must always have inner text or `aria-label` | [E0703](./errors.md#e0703-a11y-link), under `--strict-a11y` |
| A `label {for: "x"}` must name an `id="x"` that exists | [E0705](./errors.md#e0705-a11y-label-for), under `--strict-a11y` |
| An `input`, `textarea`, `select`, `slider`, `check`, `radio` or `switch` must have a name: a `label`, or an `aria-label` | [E0706](./errors.md#e0706-a11y-control), under `--strict-a11y` |
| Keyboard operations (Tab/Enter/Esc) are automatic in the runtime | Runtime guarantee |
| Focus management: an open `modal` takes the focus, keeps it, and gives it back as it closes ([Standard Library §2.3.7](./stdlib.md#_2-3-7-overlays)), and so does the dialog of `confirm`. A `drawer` and a `popover` are not modal: the page beside them stays within reach, and the focus stays where it is unless a control in them has `auto-focus` | Runtime guarantee |
| `aria-live` regions: automatic for `toast` (`role="status"`, polite) and `error` (`role="alert"`, assertive) — the tiles and the `toast` effect's banner alike, client and server; in the banner the region is its text alone, not the dismiss button beside it | Runtime guarantee |

The checked rows are **off by default and errors when on**: without `--strict-a11y` the compiler filters them out entirely rather than reporting them as warnings, so a build is silent about them; with the flag they fail the build. The runtime guarantees hold either way.

---

## 7.9 State on Hot Reload

Whether to keep or discard slot values on a development hot reload:

| slot modifier | On reload |
|---|---|
| none | Kept |
| `transient` | Discarded (returns to the initial value) |
| `volatile` | Excluded from persistence (not written to the log either, discarded on reload) |

```kumiki fragment
slot draft : Text             = ""        # kept on reload
slot toast : Option(Toast)    transient = None  # discarded on reload
slot password : Text          volatile  = ""    # not written to the episode log either
```

A slot with no modifier does not keep its value when the new code changed the slot's type, since a value of the old type may be no value of the new one, nor when the new code's refinement on the slot refuses the value: the slot starts at the new code's initial value instead. The type is compared with every type name in it expanded, a recursive type by where it recurs rather than by its name. So a change to a type it refers to counts, as does one that only widens it, such as an added variant: types are compared, not values. Renaming a type, reordering a record's fields or a union's variants, or adding or dropping `nominal` or a refinement does not count. A type too big to compare this way is compared as written, so there renaming a type counts too. The value kept is the one the old app ends with, its `app.stop` reducers included. The new code then mounts as on any mount and runs `app.init` and `app.start` again, so a value they write replaces the kept one.

---

## 7.10 Design Decision Record

| Decision | Rationale |
|---|---|
| Don't permit try/catch | Error propagation becomes implicit; make it explicit with Result |
| Roll back slots on panic | Don't leave half-finished state |
| No dedicated Suspense mechanism | Being explicit via the LoadResult type is easier for the AI to track |
| Provide confirm as an effect | UI consistency and testability |
| Enforce a11y at the warning level | Items that can be checked mechanically are protected structurally |
| Make error boundaries a tile attribute | Aligns the tile hierarchy with the error hierarchy |

---

## 7.11 Next

- How to write tests → [Testing](./testing.md)
- AI editing API → [AI Editing](./ai-edit.md)
