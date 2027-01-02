# 3.2 Navigation {#navigation}

There are two ways to move to another page: a [`link`](#link), which the user clicks, and the standard effect [`navigate`](#navigate), which a `reducer` emits.

## 3.2.1 `link` {#link}

A `link` is an element that moves to another page when it is clicked.

```kumiki fragment
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = [{id: 1, title: "Buy milk"}]

tile TodoLinks = column(
    for todo in todos
        link(to="/todos/{id}", params={"id": todo.id.show}, text=todo.title),
    link(to="/search", query={"q": "milk"}, text="Search for milk"),
    link(to="https://example.com", external=true, text="Another site"))
```

| Prop | Type | Meaning |
|---|---|---|
| `to` | `Text` | The [target](#paths) |
| `params` | `Map(Text, Text)` | The values for each `{name}` in `to` |
| `query` | `Map(Text, Text)` | The query to add to the target. A key can hold [several values](../http/requests.md#repeated) |
| `external` | `Bool` | `true` opens the target in a new tab |
| `text` | `Text` | The text to show. Children do as well |
| `prefetch`, `prefetch-args` | — | [Prefetch](#prefetch) |

A `link` to a path of this app moves without loading the HTML again, and needs nothing in `caps`. A `link` to another site, or to a `mailto:` and the like, is opened by the browser as an `<a>` of HTML is.

## 3.2.2 `navigate` {#navigate}

A `reducer` moves the app by emitting one of these [standard effects](../stdlib/effects.md).

| Effect | Capability | What it does |
|---|---|---|
| `navigate` | `nav.push` | Moves, and adds an entry to the history |
| `navigate-replace` | `nav.replace` | Moves, and replaces the current entry of the history |
| `navigate-back` | `nav.back` | Goes back one entry. It takes no argument |

```kumiki
slot term : Text = ""

tile SearchForm = form(input(bind=term, aria-label="Search for"), button(text="Search", type="submit"))

reducer search
    on=ui.submit(SearchForm)
    do= emit navigate({path: "/search", query: {"q": term}})

tile Home    = page(SearchForm)
tile Results = page(heading("Results for " + route.query.get-or("q", "")))

app Search
    caps   = [nav.push]
    routes = {"/" -> Home, "/search" -> Results}
    init   = []
```

The argument of `navigate` and `navigate-replace` is a record of these fields.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `path` | `Text` | yes | The [target](#paths) |
| `params` | `Map(Text, Text)` | no | The values for each `{name}` in `path` |
| `query` | `Map(Text, Text)` | no | The query to add to the target. A key can hold [several values](../http/requests.md#repeated) |
| `external` | `Bool` | no | `true` allows a target on another site |

To take the query of the current page along, write `query: route.query-all`.

A `reducer` on the result reads the query of the target as that of [`route`](./routes.md#route). In `on=navigate.err(_, $target)`, `$target.query` has one `Text` for each key, and `$target.query-all` has all of them.

A move to another site happens only with `external: true`. Without it the app does not move, and the result is an `.err`.

::: warning
An app that puts a value from a visitor into `path` together with `external: true` can be made to send people to any site. Use `external: true` only when the target is written in the program.
:::

## 3.2.3 Targets {#paths}

The `to` of a `link` and the `path` of `navigate` are read by the same rules.

| Form | Example | Meaning |
|---|---|---|
| starts with `/` | `"/todos"` | a path of this app ([W0233](../errors/routes.md#w0233) when no route matches it) |
| neither `/` nor a URL | `"edit"`, `"../list"` | relative to the current path: at `/docs/intro`, `"edit"` is `/docs/edit` |
| starts with `?` | `"?page=2"` | the current path with another query |
| starts with `#` | `"#faq"` | the element of this page whose `id` is `faq` |
| an `https:` or `http:` URL | `"https://example.com"` | another site |
| `mailto:`, `tel:`, `sms:` | `"mailto:a@example.com"` | the mail or phone app |

- Any other kind of URL, such as `javascript:`, leads nowhere. Such a `link` becomes an element without an `href`, and such a `navigate` gives an `.err`.
- `{name}` is replaced by the value of that name in `params`. The value is encoded for a URL, so it stays in one segment even when it holds a `/` or a `?`.
- A `{name}` that `params` does not have is left as it is. When both are literals, [W0223](../errors/routes.md#w0223) warns of it.
- A target in which a value becomes a segment `.` or `..` leads nowhere.

## 3.2.4 Scroll Position {#scroll}

| Move | Scroll position |
|---|---|
| To another page | The top |
| Back or Forward of the browser | Where the page was when it was left |
| To a hash of the same page (`#faq`) | Where the element with that `id` is in view. Unchanged when there is none |

With `scroll-restoration = false` on the `tile` of a page, moves to that page leave the scroll position alone. Moves to a hash are not affected.

```kumiki fragment
tile Chat
    scroll-restoration = false
    = page(scroll(text("Messages")))
```

The next Tab, and a screen reader, go on from where the move leads ([Accessibility](../lifecycle/accessibility.md#automatic)).

To scroll to a position of your choice, use the standard effect [`scroll-to`](../stdlib/effects.md#scroll-to).

## 3.2.5 Prefetch {#prefetch}

A `link` with `prefetch` runs a `reducer` when the `link` comes into view. It serves to load the data of the next page before the click.

```kumiki
slot todo : Text = ""

effect load-todo
    cap         = http.get
    in          = {id: Text}
    out         = Result(Text, HttpError)
    map-request = {url: "/api/todos/{id}", params: {"id": $1.id}, decode: Decoder.Text}

reducer open
    on=route.enter("/todos/:id")
    do= emit load-todo({id: $route.params.get-or("id", "")})

reducer loaded on=load-todo.ok($text, _) do= todo := $text
reducer failed on=load-todo.err(_, _)    do= todo := "Could not load it"

tile Home   = page(link(to="/todos/7", text="Todo 7", prefetch=open, prefetch-args={"id": "7"}))
tile Detail = page(text(todo))

app Prefetch
    caps   = [http.get]
    routes = {"/" -> Home, "/todos/:id" -> Detail}
    init   = []
```

| Prop | Type | Meaning |
|---|---|---|
| `prefetch` | the name of a `reducer` | The `reducer` to run when the `link` comes into view |
| `prefetch-args` | `Map(Text, Text)` | What the `reducer` reads as `$route.params` |
