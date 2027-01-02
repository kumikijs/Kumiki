# 1.5 The `effect` Layer {#effect}

An `effect` defines a request to the outside of the app, such as HTTP or storage. Defining one does nothing. It runs when a `reducer` [emits](./reducers.md#emit) it, and its result reaches a `reducer` as an event.

```kumiki fragment
type User = {id: Int, name: Text}

slot user : Option(User) = None

effect load-user
    cap         = http.get
    in          = Int
    out         = Result(User, HttpError)
    map-request = {url: "/api/users/{id}", params: {"id": $1.show}, decode: Decoder.Json(User)}

tile LoadBtn = button(text="Load")

reducer load   on=ui.click(LoadBtn)    do= emit load-user(1)
reducer loaded on=load-user.ok($u, _)  do= user := Some($u)
reducer failed on=load-user.err($e, _) do= user := None
```

`load-user` takes a number and fetches the user with it.

## 1.5.1 Syntax {#syntax}

An `effect` is written in this form ([notation](./program.md#notation)).

```ebnf
effect-def ::= 'effect' identifier clause+
clause     ::= 'cap' '=' capability
             | 'in' '=' type-expr
             | 'out' '=' type-expr
             | 'map-request' '=' expr
             | 'policy' '=' policy
             | 'retry' '=' retry

capability ::= identifier ('.' name)*
policy     ::= 'latest' | 'latest-per-key' '(' expr ')' | 'skip-while-running' | 'queue' | 'once'
             | 'debounce' '(' duration ')' | 'throttle' '(' duration ')'
             | 'share' ('(' (expr (',' 'fresh' '=' duration)? | 'fresh' '=' duration) ')')?
retry      ::= 'none' | 'linear' '(' int-literal ',' duration ')'
             | 'exponential' '(' int-literal ',' duration ',' number-literal ')'
duration   ::= int-literal ('ms' | 's' | 'm')
```

| Clause | Required | Meaning |
|---|---|---|
| `cap` | yes | The [capability](../stdlib/capabilities.md) it uses, which [`caps`](./app.md#caps) of the `app` lists too ([E0301](../errors/effects.md#e0301) otherwise) |
| `in` | yes | The type of the value passed to `emit`; `Unit` when none is |
| `out` | yes | The type of the result. Each capability allows certain types ([Results](#result)) |
| `map-request` | no | An expression that builds the actual request from the value passed ([`map-request`](#map-request)) |
| `policy` | no | What happens when it is emitted again ([`policy`](#policy)) |
| `retry` | no | How a failed request is sent again ([`retry`](#retry)) |

The clauses may be in any order. Writing one twice is [E0008](../errors/program.md#e0008).

An effect cannot have the name of a [standard effect](../stdlib/effects.md): `navigate`, `navigate-replace`, `navigate-back`, `scroll-to`, `toast`, `confirm` or `log` ([E0234](../errors/effects.md#e0234)).

## 1.5.2 Results {#result}

Each emitted request raises exactly one of these events.

| Event | Raised when | First value | Second value |
|---|---|---|---|
| `name.ok($value, $input)` | it succeeded | the result | the value passed to `emit` |
| `name.err($error, $input)` | it failed | the error | the value passed to `emit` |

An effect whose `out` is a [`Stream(T, E)`](../http/streams.md) also raises `name.item($value, $input)` before that, once for each part of the answer.

`cap` and `out` decide the types of the values.

| `cap` | Type to write in `out` | Type of `$value` | Type of `$error` |
|---|---|---|---|
| `http.get` `http.post` `http.put` `http.patch` `http.delete` | `Result(T, HttpError)` or `Stream(T, HttpError)` ([E0307](../errors/effects.md#e0307) otherwise) | `T` | [`HttpError`](../http/requests.md#http-error) |
| `storage.read` `storage.write` `session.*` `indexed.*` | `Result(T, Text)` ([E0306](../errors/effects.md#e0306) otherwise) | `T` | `Text` |
| `storage.watch` | `Stream(T, Text)` ([E0306](../errors/effects.md#e0306) otherwise) | `T` | `Text` |
| `socket.connect` | `Stream(T, SocketError)` ([E0311](../errors/effects.md#e0311) otherwise) | `T` | [`SocketError`](../http/streams.md#socket-error) |
| `socket.send` | `Result(Unit, SocketError)` ([E0311](../errors/effects.md#e0311) otherwise) | `()` | `SocketError` |
| `http.cancel` | `Unit` ([E0303](../errors/effects.md#e0303) otherwise) | — | — |
| [Any other capability](../stdlib/capabilities.md) | `Result(T, E)`, or `Stream(T, E)` when the host implements it | `T` | what the host's implementation answers |

With a `Stream`, the `T` is the `$value` of `.item`. That of `.ok` is `()`.

When no `reducer` takes the `.err` of an effect, its failure is written to the console as an error, and fails a check such as `kumiki smoke`. For a failure that can be ignored, write a `reducer` that does nothing.

## 1.5.3 `map-request` {#map-request}

`map-request` is an expression that makes the request the capability takes from the value of `in`. In it, `$1` is the value passed to `emit`.

- Each capability takes certain fields, defined in [HTTP requests](../http/requests.md#request), [Storage requests](../http/storage.md#requests) and [Other requests](../stdlib/capabilities.md#requests). A field it does not take is [E0215](../errors/types.md#e0215), and a needed one that is missing is [E0309](../errors/effects.md#e0309).
- It may read a `slot` and call a `fn`.
- With `in=Unit` there is no `$1` ([E0103](../errors/expressions.md#e0103)).
- Without a `map-request`, the value of `in` is the request.

## 1.5.4 `policy` {#policy}

`policy` decides what happens when an `effect` is emitted again before its last request is over.

| `policy` | The new request | The request that is running |
|---|---|---|
| none written | starts at once | goes on; both results arrive |
| `latest` | starts at once | is aborted |
| `latest-per-key(expr)` | starts at once | is aborted when its value of the expression is the same |
| `skip-while-running` | starts at once when none is running; otherwise the `emit` is dropped | goes on |
| [`share`](#share) | starts at once when none of the same key is running; otherwise the `emit` is dropped | goes on |
| `queue` | starts when the one before it is over | goes on |
| `debounce(time)` | starts once the time has passed since the last `emit`; an earlier `emit` still waiting is dropped | a read is aborted; a write goes on |
| `throttle(time)` | starts at once; until the time has passed since then, any other `emit` is dropped | goes on |
| `once` | starts at once; a later `emit` of the same value is dropped | goes on |

The result of a request that the `policy` aborted does not arrive: neither its `.ok` nor its `.err` is raised. So the `.err` of an effect runs for a request that failed, and not for one that a newer one replaced.

A read is an effect on `http.get`, `storage.read`, `storage.watch`, `session.read`, `indexed.read`, `clipboard.read`, `geo.read` or `socket.connect`. Every other effect is a write.

The expression of `latest-per-key` may use `$1` and slots, as `map-request` does. This effect keeps the newest request for each user.

```kumiki fragment
effect load-avatar
    cap         = http.get
    in          = {user: Int, size: Int}
    out         = Result(Bytes, HttpError)
    policy      = latest-per-key($1.user)
    map-request = {url: "/avatars/" + $1.user.show, decode: Decoder.Bytes}
```

The type of the expression may not contain a `Float`, a `File` or a `Decoder` ([E0233](../errors/effects.md#e0233)).

### `share`: One Request for Several Readers {#share}

`share` lets each part of a page load what it shows, without a second request for the same data.

```kumiki fragment
type User = {id: Int, name: Text}

slot users : Map(Int, User) = {}

effect load-user
    cap         = http.get
    in          = Int
    out         = Result(User, HttpError)
    policy      = share(fresh=30s)
    map-request = {url: "/api/users/" + $1.show, decode: Decoder.Json(User)}

effect rename-user
    cap         = http.put
    in          = User
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/users/" + $1.id.show, body: Json($1), decode: Decoder.None}

tile Header  = text("Header")
tile Profile = text("Profile")

reducer header-needs  on=tile.mount(Header)        do= emit load-user(1)
reducer profile-needs on=tile.mount(Profile)       do= emit load-user(1)
reducer loaded        on=load-user.ok($user, $id)  do= users[$id] := $user
reducer renamed       on=rename-user.ok(_, $user)  do= emit load-user.refetch($user.id)
```

One request is sent although both tiles ask, and `loaded` runs once.

| Written as | Key | How long a result stays fresh |
|---|---|---|
| `share` | the value passed to `emit` | not at all |
| `share(fresh=time)` | the value passed to `emit` | the time |
| `share(expr)` | the value of the expression | not at all |
| `share(expr, fresh=time)` | the value of the expression | the time |

- An `emit` whose key has a running request sends nothing. The result of that request serves it.
- An `emit` whose key has a fresh result sends nothing, and raises neither `.ok` nor `.err`: the `slot` already holds the result. The time counts from the last `.ok`. An `.err` is never fresh.
- `emit name.refetch(value)` sends a request all the same. It aborts a running request of the key, whose result does not arrive. Use it when the data is known to have changed. An effect with another `policy` has no `.refetch` ([E0104](../errors/effects.md#e0104)).
- The expression may use `$1` and slots, as that of `latest-per-key` does. Write one when the request depends on a `slot` too.

As the app stops:

- a `storage.write` or `session.write` that `debounce` or `queue` holds runs at once, and any other waiting request is dropped;
- a running request is aborted, and its result does not arrive;
- a request emitted by a reducer of [`app.stop`](../lifecycle/events.md#app-stop) starts at once whatever its `policy`.

## 1.5.5 `retry` {#retry}

`retry` decides how many times a request is sent, the first time included, and how long to wait in between.

| `retry` | Times sent | Wait |
|---|---|---|
| none written, `none` | once | — |
| `linear(N, time)` | at most N | the time, each time |
| `exponential(N, time, factor)` | at most N | the time at first, then the last wait times the factor |

`exponential(3, 200ms, 2.0)` sends at most three times: the second 200 milliseconds after the first failed, and the third 400 milliseconds after the second failed. When all of them fail, `.err` is raised with the last error.

The `status` of the error decides whether the request is sent again.

| Error | Sent again |
|---|---|
| `status` of 500 or more | yes |
| `status` of 0 (no connection, a timeout) | yes |
| any other `status` | no |
| no `status` (`storage.*` and others) | yes |

What is tried again once an answer has begun is defined for each kind of [`Stream`](../http/streams.md). Each `.item` starts the count anew.

A request that was cancelled, or that failed before it was sent (because its URL is malformed, for example), is not sent again.

## 1.5.6 Cancelling a Request {#cancel}

`emit` written as an expression gives an [`EffectId`](../stdlib/types.md#effect-id), which stands for the request it started. Passing it to an `effect` on the capability `http.cancel` cancels the request.

```kumiki fragment
slot running : EffectId = EffectId.none

effect export-all cap=http.get in=Unit out=Result(Text, HttpError)
                  map-request={url: "/api/export", decode: Decoder.Text}
effect cancel     cap=http.cancel in=EffectId out=Unit

tile StartBtn  = button(text="Export")
tile CancelBtn = button(text="Cancel")

reducer start on=ui.click(StartBtn)  do= running := emit export-all()
reducer stop  on=ui.click(CancelBtn) do= emit cancel(running)
reducer done  on=export-all.ok(_, _) do= running := EffectId.none
reducer fail  on=export-all.err($e, _) do= running := EffectId.none
```

- Cancelling a running request raises its `.err` at once, and its answer does not arrive any more. The error is an `HttpError` with the `status` 0 and the `message` `"aborted"`, a [`SocketError`](../http/streams.md#socket-error) with the `code` 0 and the same `message`, or the `Text` `"aborted"` for `storage.*` and the like.
- Cancelling a request that `queue` or `debounce` holds keeps it from starting. It raises neither `.ok` nor `.err`.
- Cancelling a request that is over, or `EffectId.none`, does nothing.
- The `EffectId` of an `emit` that the `policy` dropped stands for the request that remained in its place.

## 1.5.7 Asking Whether a Request Is Running {#running}

`name.running` is a `Bool` that is `true` while a request of the `effect` is running. `name.running(input)` asks about the requests that were given that value. No `slot` is needed for a button that waits or a mark that turns.

```kumiki fragment
type Note = {id: Int, title: Text}

slot notes : List(Note) = []

effect remove-note
    cap         = http.delete
    in          = Int
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/notes/" + $1.show, decode: Decoder.None}

tile RemoveBtn in=Note =
    button(text="Remove " + $1.title, disabled=remove-note.running($1.id), data-id=$1.id)

tile Notes = column(for n in notes RemoveBtn(n))

reducer remove  on=ui.click(RemoveBtn)    do= emit remove-note($el.data-id)
reducer removed on=remove-note.ok(_, $id) do= notes := notes.filter($1.id != $id)
reducer failed  on=remove-note.err(_, _)  do= ()
```

`disabled` is `true` only for the note that is being removed.

- A request is running from its `emit` until its `.ok` or `.err` is raised. The time it waits for its turn in `queue` or `debounce`, or for the next try of [`retry`](#retry), counts as well.
- A request that was [cancelled](#cancel), or aborted by the `policy`, is not running any more.
- A request starts after the `reducer` that emits it, and is over before the `reducer` that takes its result. Neither of them finds it running. A `reducer` on an `.item` does.
- With `latest-per-key` and `share`, two values that give the same key count as one.
- The page is updated when the answer changes.
- The value after `.running` must be of the type of `in` ([E0201](../errors/types.md#e0201)). An effect with `in=Unit` takes none ([E0213](../errors/expressions.md#e0213)).
- A `fn` ([E0305](../errors/expressions.md#e0305)) and the initial value of a `slot` ([E0304](../errors/reducers.md#e0304)) cannot ask. Pass the answer to the `fn` as an argument.
- Where a `slot` or a name such as that of a `for` is the same as that of the effect, `name` is that value.

A test writes the requests that are running in [`given.running`](../testing/tests.md#running).

## 1.5.8 Lengths of Time {#duration}

A length of time is a whole number followed by a unit. `policy`, `retry` and [`timer`](../lifecycle/events.md#timer) take one.

| Unit | Meaning | Example |
|---|---|---|
| `ms` | milliseconds | `300ms` |
| `s` | seconds | `5s` |
| `m` | minutes | `10m` |

The longest is 2147483647 milliseconds, about 24.8 days. In expressions, a length of time is a value of the type [`Duration`](../stdlib/values.md#duration).
