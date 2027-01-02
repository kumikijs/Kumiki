# 6.1 HTTP Requests {#http}

An HTTP request is sent by an [`effect`](../language/effects.md) on one of these capabilities, which decides the method.

| Capability | Method |
|---|---|
| `http.get` | GET |
| `http.post` | POST |
| `http.put` | PUT |
| `http.patch` | PATCH |
| `http.delete` | DELETE |

```kumiki
type Todo = {id: Int, title: Text, done: Bool}

slot todos : List(Todo) = []
slot title : Text       = ""
slot error : Text       = ""

effect load-todos
    cap         = http.get
    in          = {done: Bool}
    out         = Result(List(Todo), HttpError)
    map-request = {url: "/api/todos", query: {"done": $1.done.show}, decode: Decoder.Json(List(Todo))}

effect add-todo
    cap         = http.post
    in          = {title: Text}
    out         = Result(Todo, HttpError)
    map-request = {url: "/api/todos", body: Json($1), decode: Decoder.Json(Todo)}

reducer loaded     on=load-todos.ok($todos, _) do= todos := $todos
reducer not-loaded on=load-todos.err($e, _)    do= error := $e.message
reducer added      on=add-todo.ok($todo, _)    do= todos := todos.push($todo)
reducer not-added  on=add-todo.err($e, _)      do= error := $e.message

tile AddForm = form(input(bind=title, required=true, aria-label="Todo"), button(text="Add"))

reducer add
    on=ui.submit(AddForm)
    do= emit add-todo({title: title})

tile Home = page(AddForm, for todo in todos text(todo.title), text(error))

app Todos
    caps   = [http.get, http.post]
    routes = {"/" -> Home}
    init   = [load-todos({done: false})]
```

## 6.1.1 Request Fields {#request}

A [`map-request`](../language/effects.md#map-request) builds a record of these fields.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `url` | `Text` | yes, unless there is a [`base-url`](./configuration.md#base-url) | The URL to send the request to |
| `params` | `Map(Text, Text)` | no | The values for each `{name}` in `url` |
| `query` | `Map(Text, Text)` | no | The query to add to the URL. A key can hold [several values](#repeated) |
| `headers` | `Map(Text, Text)` | no | The headers of the request |
| `body` | any | no, and not allowed on `http.get` | [What to send](#body) |
| `decode` | `Decoder` | no | [How to read the response](#decode) |

- The values of `params` and `query` are encoded for a URL. A value in `params` stays in one segment even when it holds a `/` or a `?`.
- A `{name}` that `params` does not have is sent as it is. In a literal, [W0223](../errors/routes.md#w0223) warns of it.
- A URL whose `..` climbs above its start, and one in which a value of `params` becomes `.` or `..`, is not sent. The result is an `.err` whose `status` is 0.
- Names are quoted. `headers: {Content-Type: "text/csv"}` is a record, and so [E0201](../errors/types.md#e0201).
- The time limit and the use of cookies are [settings of the whole app](./configuration.md).

## 6.1.2 What to Send {#body}

`body` is a value of `HttpBody(T)`.

| Value | What is sent | `Content-Type` |
|---|---|---|
| `Json(value)` | the [JSON](./json.md) of the value | `application/json` |
| `Form(Map(Text, Text))` | text of the form `a=1&b=2` | `application/x-www-form-urlencoded` |
| `Multipart(Map(Text, FormValue))` | texts and files | `multipart/form-data` |
| `Text(text)` | the text as it is | none |
| `Bytes(bytes)` | the bytes as they are | none |
| `Empty` | nothing | none |

- A [`FormValue`](../stdlib/types.md#domain) is a text, `TextV(Text)`, or a file, `FileV(File)`.
- A key of a `Form` and of a `Multipart` can hold [several values](#repeated).
- Any other value is sent as `Json` would send it.

## 6.1.3 Reading the Response {#decode}

`decode` says what the body of the response is read as. The value read is what the `reducer` on `.ok` receives.

| `decode` | Type of the value |
|---|---|
| `Decoder.Json(T)` | `T`, read from [JSON](./json.md) |
| `Decoder.Text` | `Text` |
| `Decoder.Bytes` | `Bytes` |
| `Decoder.None` | `Unit`. The body is not read |
| `Decoder.Response(…)` | [`HttpResponse(T)`](#response): the body, the status and the headers |
| `Decoder.Event(…)` | `ServerEvent(T)`: an event of a [response read as it arrives](./streams.md#server-event) |

- The type of the value has to be the `T` in `Result(T, HttpError)` of `out` ([E0310](../errors/effects.md#e0310)).
- Without a `decode`, the body is read as JSON and handed on without a check of its type ([W0236](../errors/effects.md#w0236)).
- Use `Decoder.None` for a response without a body, such as a 204.
- To show a response while the rest is on the way, write `out=Stream(T, HttpError)` ([A response as it arrives](./streams.md#response)). `Decoder.Event` is for that alone ([E0201](../errors/types.md#e0201)).

### The Status and the Headers {#response}

`Decoder.Response(…)` hands on the status and the headers of the response beside its body, which is read by the decoder in the parentheses.

```kumiki fragment
type Post = {id: Int, title: Text}

slot posts : List(Post) = []
slot total : Option(Text) = None

effect load-posts
    cap         = http.get
    in          = Unit
    out         = Result(HttpResponse(List(Post)), HttpError)
    map-request = {url: "/api/posts", decode: Decoder.Response(Decoder.Json(List(Post)))}

reducer loaded
    on=load-posts.ok($response, _)
    do= posts := $response.body
        total := $response.headers.get("x-total-count")
```

An `HttpResponse(T)` is a record of these fields.

| Field | Type | Meaning |
|---|---|---|
| `status` | `HttpStatus` | The status of the response |
| `headers` | `Map(Text, Text)` | The headers of the response |
| `body` | `T` | The value read from the body |

- The names in `headers` are in small letters, whatever the server writes. A name with a capital finds nothing ([W0241](../errors/effects.md#w0241)).
- Of a response from another origin, the browser shows only a few headers, such as `content-type`. The server has to list any other in `Access-Control-Expose-Headers`. It never shows `set-cookie`.

## 6.1.4 `HttpError` {#http-error}

The `.err` of a request that failed carries an `HttpError`, a record of these fields.

| Field | Type | Meaning |
|---|---|---|
| `status` | `HttpStatus` | The status of the response, or 0 when there is none |
| `message` | `Text` | Why it failed |
| `body` | `Option(Text)` | The body of the response |
| `headers` | `Map(Text, Text)` | The headers of the response, as in an [`HttpResponse`](#response). Empty when there is none |

Their values depend on the failure.

| Failure | `status` | `message` | `body` |
|---|---|---|---|
| a response outside the 200s | the status of the response | the text that came with the status, which may be empty | the body of the response |
| a body that cannot be read or does not fit the type | the status of the response | the reason, after `"decode failed: "` | the body of the response |
| no connection | 0 | the error of the browser | `None` |
| the [`timeout`](./configuration.md) has passed | 0 | `"timeout"` | `None` |
| a [cancel](../language/effects.md#cancel) | 0 | `"aborted"` | `None` |
| a request that cannot be sent, for its URL or its body | 0 | the reason | `None` |

- Whether the request is sent again is decided by [`retry`](../language/effects.md#retry).
- What every request does on a certain status is set by [`on-401` and the like](./configuration.md#status-handlers).
- An `HttpError` written in a program, such as in a test, may leave out `headers`.

### A Body That Says What Is Wrong {#error-body}

`body` is the text as it came. When the server describes the failure in JSON, read it with [`T.from-json`](../stdlib/functions.md#from-json).

```kumiki fragment
type Refusal = {message: Text, errors: Map(Text, List(Text))}

slot refused : Map(Text, List(Text)) = {}
slot notice  : Text = ""

effect sign-up
    cap         = http.post
    in          = {name: Text}
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/users", body: Json($1), decode: Decoder.None}

reducer rejected
    on=sign-up.err($e, _)
    do= match Refusal.from-json($e.body.get-or("")) with
            | Ok(refusal) -> { refused := refusal.errors
                               notice  := refusal.message }
            | Err(_)      -> notice := $e.message
```

## 6.1.5 Headers Added for You {#headers}

| Header | Added when |
|---|---|
| `Accept: application/json` | `decode` is a `Decoder.Json`, or left out. Another is sent for a [`Stream`](./streams.md#response) |
| `Content-Type` | as in the table of [what to send](#body) |

When several places set the same header, the `headers` of the request win over the [`headers` of the app](./configuration.md#headers), and those win over this table. Names of headers are compared without regard to case. The `Content-Type` of a `Multipart` cannot be changed.

## 6.1.6 Several Values Under One Key {#repeated}

In a `query`, a `Form` and a `Multipart`, a key can hold a `List` in place of one value. The key is then sent once for each value, in the order of the list.

```kumiki fragment
effect upload
    cap         = http.post
    in          = {title: Text, photos: List(File)}
    out         = Result(Unit, HttpError)
    map-request = {
        url: "/api/albums",
        body: Multipart({"title": TextV($1.title), "photos": $1.photos.map(FileV($1))}),
        decode: Decoder.None
    }
```

| Value | What is sent |
|---|---|
| `query: {"sort": "name", "tag": ["b", "a"]}` | `?sort=name&tag=b&tag=a` |
| `Form({"tag": ["b", "a"]})` | `tag=b&tag=a` |
| `Multipart({"photos": [FileV(x), FileV(y)]})` | two parts named `photos`: `x`, then `y` |
| `query: {"tag": []}` | nothing for `tag` |

- Keys with one value and keys with a list can stand in the same `Map`, which a `Map` elsewhere does not allow. A `Map(Text, List(Text))` can be passed as it is too.
- A diagnostic writes the type of such a value as `Text or List(Text)`. It cannot be written in a program.
- The values of a repeated key in the URL of the page are read from [`route.query-all`](../routing/routes.md#route).

## 6.1.7 Sending Again {#again}

Each `emit` sends a request. The `policy` of the effect sends fewer.

| To do this | Write |
|---|---|
| Load data that several parts of a page show once, and keep it for a time | [`policy=share(fresh=30s)`](../language/effects.md#share) |
| Load it again after it changed | [`emit name.refetch(value)`](../language/effects.md#share) |
| Not save twice when a button is clicked twice | [`policy=skip-while-running`](../language/effects.md#policy) |
| Use the answer to the newest request only | [`policy=latest`](../language/effects.md#policy) |
| Send a request that failed again | [`retry`](../language/effects.md#retry) |
