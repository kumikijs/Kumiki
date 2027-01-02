# 6.3 HTTP Configuration {#configuration}

`http` of the `app` holds the settings that all [HTTP requests](./requests.md) share.

```kumiki
type Session = {token: Text}

slot session : Option(Session) volatile = None
slot todos   : List(Text) = []

fn auth(session: Option(Session)) -> Map(Text, Text)
    = match session with
        | Some(s) -> {"Authorization": "Bearer " + s.token}
        | None    -> {}

effect load-todos
    cap         = http.get
    in          = Unit
    out         = Result(List(Text), HttpError)
    map-request = {url: "/todos", decode: Decoder.Json(List(Text))}

reducer loaded     on=load-todos.ok($todos, _) do= todos := $todos
reducer not-loaded on=load-todos.err(_, _)     do= todos := []

reducer signed-out
    on=app.http-401
    do= session := None
        emit navigate({path: "/login"})

tile Home  = page(for todo in todos text(todo))
tile Login = page(heading("Sign in"))

app Todos
    caps   = [http.get, nav.push]
    routes = {"/" -> Home, "/login" -> Login}
    init   = [load-todos()]
    http   = {
        base-url: "https://api.example.com/v1",
        headers: auth(session),
        timeout: Duration.s(10),
        on-401: signed-out
    }
```

| Field | Type | When left out | Meaning |
|---|---|---|---|
| `base-url` | `Text` | the server of the page | [The URL to put before the `url` of a request](#base-url) |
| `headers` | `Map(Text, Text)` | none | [The headers for every request](#headers) |
| `timeout` | `Duration`, or an `Int` of milliseconds | 30 seconds | How long to wait for the response. After that, the result is an `.err` whose `status` is 0 and whose `message` is `"timeout"`. For a [`Stream`](./streams.md#response), the time until the response begins |
| `credentials` | `"omit"` `"same-origin"` `"include"` | `"same-origin"` | Where cookies are sent, as in `credentials` of fetch |
| `on-401`, `on-403`, `on-5xx` | the name of a `reducer` or an `effect` | none | [What to do on a status](#status-handlers) |

`base-url`, `headers`, `timeout` and `credentials` take an expression. It is computed for every request, so a change of a `slot` shows from the next request on.

::: tip
For a sign-in, an HttpOnly cookie that the server sets is safer than a token in a `slot` or in `localStorage`. Write `credentials: "include"` to send cookies to an API on another server.
:::

## 6.3.1 `base-url` {#base-url}

The `url` of a request is joined to the `base-url` as follows.

| `url` | Where it goes with the `base-url` `https://api.example.com/v1` |
|---|---|
| `"/todos"`, `"todos"` | `https://api.example.com/v1/todos` |
| `"?page=2"` | `https://api.example.com/v1?page=2` |
| `"https://other.example.com/a"` | `https://other.example.com/a` |

When the `base-url` has a `?` or a `#`, the `url` is added to its end as it is.

## 6.3.2 `headers` {#headers}

`headers` go only with requests to the origin (scheme, host and port) of the `base-url`, or to the origin of the page when there is no `base-url`. A header for authentication never goes to another server.

When a request has the same header in its own [`headers`](./requests.md#request), that one is used.

## 6.3.3 Handling a Status {#status-handlers}

| Field | Response | Takes the name of |
|---|---|---|
| `on-401` | 401 | a `reducer`, or an `effect` that [renews the sign-in](#renew) |
| `on-403` | 403 | the same as `on-401` |
| `on-5xx` | the 500s | a `reducer` |

The `reducer` waits for the event `app.http-401`, `app.http-403` or `app.http-5xx`. In its `on=`, it can name the error, an [`HttpError`](./requests.md#http-error), and the effect that failed, a `Text` with its name.

```kumiki fragment
slot notice : Text = ""

reducer trouble
    on=app.http-5xx($error, $effect)
    do= notice := $effect + " failed: " + $error.message
```

- The `reducer` runs after the reducers on `.err` of the effect that failed.
- What that effect was given is not among the values. Receive it from its `.err`.
- A name that is no `reducer` is [E0102](../errors/reducers.md#e0102).

## 6.3.4 Renewing the Sign-In {#renew}

An `effect` named by `on-401` or `on-403` gets the app let in again, by fetching a new token for example. A request that fails with the status waits for it, and is sent again.

```kumiki
slot token   : Option(Text) volatile = None
slot orders  : List(Text) = []
slot message : Text = ""

fn auth(token: Option(Text)) -> Map(Text, Text)
    = match token with
        | Some(t) -> {"Authorization": "Bearer " + t}
        | None    -> {}

effect load-orders
    cap         = http.get
    in          = Unit
    out         = Result(List(Text), HttpError)
    map-request = {url: "/orders", decode: Decoder.Json(List(Text))}

effect refresh
    cap         = http.post
    in          = Unit
    out         = Result(Text, HttpError)
    map-request = {url: "/session", decode: Decoder.Text}

reducer loaded     on=load-orders.ok($orders, _) do= orders := $orders
reducer not-loaded on=load-orders.err($e, _)     do= message := $e.message
reducer refreshed  on=refresh.ok($token, _)      do= token := Some($token)
reducer signed-out on=refresh.err(_, _)          do= token := None
                                                     emit navigate({path: "/login"})

tile Home  = page(for order in orders text(order), text(message))
tile Login = page(heading("Sign in"))

app Shop
    caps   = [http.get, http.post, nav.push]
    routes = {"/" -> Home, "/login" -> Login}
    init   = [load-orders()]
    http   = {base-url: "/api", headers: auth(token), on-401: refresh}
```

| The `effect` ends in | The request that waited |
|---|---|
| `.ok` | is sent again once its reducers have run, with the `headers` and the `map-request` computed anew |
| `.err` | ends in its own `.err`, with the error it failed with |

- The first failure of a request that is sent again reaches no `reducer`.
- The `in` of the `effect` is `Unit` ([E0201](../errors/types.md#e0201)). It runs at once, whatever its `policy`.
- While it runs, every other request that fails with the status waits for the same run. So does one that fails later but was sent before the run was over: it is sent again, or ends in its `.err`, without another run.
- A request is sent again once. When it fails with the status again, its `.err` is raised.
- A failure of an `effect` that `on-401` or `on-403` names is raised as its `.err`, also with one of these statuses.
- A request that waits can be [cancelled](../language/effects.md#cancel), and its [`policy`](../language/effects.md#policy) still applies to it.
- In [server rendering](../runtime/ssr.md#server), the browser sends the request again, and not the server.
