# 3.3 Route Events {#route-events}

A `reducer` can run when a page is entered or left. Use it to load data, to check that the user is signed in, or to ask about unsaved changes.

```kumiki
slot todo    : Text = ""
slot editing : Bool = false

effect load-todo
    cap         = http.get
    in          = {id: Text}
    out         = Result(Text, HttpError)
    map-request = {url: "/api/todos/{id}", params: {"id": $1.id}, decode: Decoder.Text}

reducer open
    on=route.enter("/todos/:id")
    do= emit load-todo({id: $route.params.get-or("id", "")})

reducer close
    on=route.leave("/todos/:id")
    do= editing := false

reducer loaded on=load-todo.ok($text, _) do= todo := $text
reducer failed on=load-todo.err(_, _)    do= todo := "Could not load it"

tile Home   = page(link(to="/todos/1", text="Todo 1"))
tile Detail = page(text(todo), check(bind=editing, label="Edit"))

app Todos
    caps   = [http.get]
    routes = {"/" -> Home, "/todos/:id" -> Detail}
    init   = []
```

| Event | When it happens |
|---|---|
| `route.enter("pattern")` | Just after the route is entered, the first route of the app included |
| `route.leave("pattern")` | Just before the route is left |
| `route.error("pattern")` | When showing the route panics ([Route errors](../lifecycle/errors.md#route-error)) |

- The argument is a pattern written with `->` in `routes` or [`sub-routes`](./nested.md), spelled the same. A pattern that is not there is [E0228](../errors/routes.md#e0228). It is neither an actual path nor a glob: `"/*"` does not stand for every route.
- The `reducer` reads the route from `$route`, which has the type of [`route`](./routes.md#route). It is the route entered for `route.enter`, and the route left for `route.leave`.

## 3.3.1 Order {#order}

| Move | Events |
|---|---|
| To another path, even one of the same pattern | `route.leave` of the old route, then `route.enter` of the new one |
| To a target with a hash (`#faq`) on the same path and query | none |
| Any other move to the same path, even to the same URL | `route.enter` |
| The app opens | `app.start`, then `route.enter` |

- With [rendering on a server](../runtime/ssr.md#server), the `route.enter` of the page happens on the server, before `app.start`.
- With [nested routes](./nested.md), `route.enter` happens for the parent and then the child, and `route.leave` for the child and then the parent.
- Reducers on the same event run in the order they are written.
- When one of them emits `navigate` or `navigate-replace`, that move begins and the reducers after it do not run.

## 3.3.2 Checks on Entering {#enter-guard}

When a page may be shown only under a condition, a `reducer` on `route.enter` emits `navigate-replace` to send the user to another page.

```kumiki
type Session = Unknown | SignedOut | SignedIn(Text)

slot session : Session = Unknown

effect load-session
    cap         = storage.read
    in          = Unit
    out         = Result(Option(Text), Text)
    map-request = {key: "session", decode: Decoder.Json(Text)}

reducer start
    on=app.start
    do= emit load-session()

reducer session-loaded
    on=load-session.ok($name, _)
    do= session := match $name with | Some(name) -> SignedIn(name) | None -> SignedOut
        emit navigate-replace({path: route.path, query: route.query})

reducer session-unread
    on=load-session.err(_, _)
    do= session := SignedOut
        emit navigate-replace({path: route.path, query: route.query})

reducer require-session
    on=route.enter("/inbox")
    do= if session == SignedOut then emit navigate-replace({path: "/login"}) else ()

tile Login = page(heading("Sign in"))
tile Inbox = page(
    match session with
        | SignedIn(name) -> heading("Inbox of " + name)
        | Unknown        -> spinner()
        | SignedOut      -> text(""))

app Guarded
    caps   = [storage.read, nav.replace]
    routes = {"/" ->> "/inbox", "/inbox" -> Inbox, "/login" -> Login}
    init   = []
```

The `route.enter` of the first route happens before any result of an effect that `init` or `app.start` emitted arrives. The program above deals with it as follows.

- `Unknown` stands for "no result yet", and nobody is sent anywhere while it lasts.
- When the result arrives, `navigate-replace` to the same path makes `route.enter` happen again, and the check runs with the `session` that is now known.

## 3.3.3 Checks on Leaving {#leave-guard}

When a `reducer` on `route.leave` emits [`confirm`](../stdlib/effects.md#confirm), the move waits for the answer.

```kumiki
slot memo  : Text = ""
slot saved : Text = ""

reducer guard
    on=route.leave("/edit")
    do= if memo != saved
            then emit confirm({title: "Discard the changes?", onYes: discard, onNo: stay})
            else ()

reducer discard on=confirm.answer do= memo := saved
reducer stay    on=confirm.answer do= ()

tile Home = page(link(to="/edit", text="Edit"))
tile Edit = page(textarea(bind=memo, aria-label="Memo"), link(to="/", text="Back"))

app Editor
    caps   = [notification.show]
    routes = {"/" -> Home, "/edit" -> Edit}
    init   = []
```

| Answer | What happens |
|---|---|
| Yes | The `onYes` reducer runs, and the app moves |
| No | The `onNo` reducer runs, and the app stays. The URL and the history are as they were |

- Until the answer, the old page stays on show and `route` does not change.
- A move that begins before the answer closes the dialog and replaces the first move. Neither `onYes` nor `onNo` runs.
- Only a `confirm` emitted by a `reducer` on `route.leave` holds the move.
- Closing the tab, reloading and moving to another site cannot be held.
