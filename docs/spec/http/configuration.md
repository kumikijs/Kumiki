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
| `timeout` | `Duration`, or an `Int` of milliseconds | 30 seconds | How long to wait for the response. After that, the result is an `.err` whose `status` is 0 and whose `message` is `"timeout"` |
| `credentials` | `"omit"` `"same-origin"` `"include"` | `"same-origin"` | Where cookies are sent, as in `credentials` of fetch |
| `on-401`, `on-403`, `on-5xx` | the name of a `reducer` | none | [What to do on a status](#status-handlers) |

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

| Field | Response | `on=` of the `reducer` |
|---|---|---|
| `on-401` | 401 | `app.http-401` |
| `on-403` | 403 | `app.http-403` |
| `on-5xx` | the 500s | `app.http-5xx` |

- The `reducer` runs after the reducers on `.err` of the effect that failed.
- Events such as `app.http-401` carry no value. Where the error itself is needed, receive it from `.err` of the effect.
- A name that is no `reducer` is [E0102](../errors/reducers.md#e0102).
