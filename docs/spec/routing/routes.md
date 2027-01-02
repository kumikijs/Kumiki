# 3.1 Routes {#routes}

A route says which `tile` a path of the URL shows. Routes are written in `routes` of the [`app`](../language/app.md).

```kumiki
slot items : Map(Text, Text) = {"1": "Buy milk"}

tile Home     = page(heading("Home"), link(to="/todos/1", text="The first todo"))
tile Todo     = page(heading(items.get-or(route.params.get-or("id", ""), "No such todo")))
tile NotFound = page(heading("Page not found"))

app TodoApp
    caps   = []
    routes = {
        "/"          -> Home,
        "/todos/:id" -> Todo,
        "/tasks/:id" ->> "/todos/:id",
        "/404"       -> NotFound
    }
    init   = []
```

| Form | Meaning |
|---|---|
| `"pattern" -> Tile` | A path that matches the pattern shows `Tile` |
| `"pattern" ->> "target"` | A path that matches the pattern is [redirected](#redirects) to another path |

Moving between pages does not make the browser load the HTML again. Only the URL and the `tile` on show change. The server has to answer every path with the same HTML.

## 3.1.1 Patterns {#patterns}

A pattern is a list of segments separated by `/`.

| Segment | Matches | Example | Paths it matches |
|---|---|---|---|
| fixed text | a segment with the same text | `/todos` | `/todos` |
| `:name` | any one segment. Its value goes into `route.params` | `/todos/:id` | `/todos/42` |
| `*` | all the rest, which may be nothing | `/docs/*` | `/docs`, `/docs/a`, `/docs/a/b` |

- The query (from `?`) and the hash (from `#`) play no part in the match. Their values are in [`route`](#route).
- The value of `:name` is the segment with its URL encoding undone: the `id` of `/todos/a%2Fb` is `"a/b"`. A segment that cannot be decoded is kept as it is.
- Fixed text may hold any character, such as `/ja/概要`.
- Writing the same pattern twice is [E0008](../errors/program.md#e0008).

## 3.1.2 Precedence {#order}

When several patterns match a path, they are compared segment by segment from the left. The first segment of a different kind decides, in this order:

1. fixed text
2. `:name`
3. `*`

When every segment is of the same kind, the pattern written first is used. `/todos/new`, for example, goes to `"/todos/new"` rather than `"/todos/:id"`, whichever is written first. The patterns of redirects are compared in the same way.

## 3.1.3 `/404` {#not-found}

The `tile` at `"/404"` shows at every path that no pattern matches. The URL does not change, and `route.path` is the path that was asked for.

- Without `"/404"`, a page with a heading and a link to `/` shows. The link is there only when a route matches `/`.
- `"/404"` can be neither a redirect nor an entry of `sub-routes` ([E0001](../errors/routes.md#e0001)). To send the paths that nothing matches to another page, write `"/*" ->> "/"`.
- An app whose only route is `"/"`, with no `link` and no effect that navigates, shows that page at every path.

## 3.1.4 The `tile` of a Route {#target}

- The `tile` of a route has no `in` ([E0213](../errors/expressions.md#e0213)). It reads the values of the URL from `route`.
- A `tile` whose body is not one element, such as a `for` or a `when`, is shown in a `box`.

## 3.1.5 `route` {#route}

`route` is a `slot` that holds the route on show. It exists without being declared, and it can only be read.

| Field | Type | Meaning | Value at `/todos/42?tab=a#top` |
|---|---|---|---|
| `path` | `Text` | The path of the URL, still encoded | `"/todos/42"` |
| `pattern` | `Text` | The pattern as written in `routes` | `"/todos/:id"` |
| `params` | `Map(Text, Text)` | The values that `:name` matched | `{"id": "42"}` |
| `query` | `Map(Text, Text)` | The values of the query. The last one of a key that is repeated | `{"tab": "a"}` |
| `query-all` | `Map(Text, List(Text))` | Every value of each key of the query, in the order of the URL | `{"tab": ["a"]}` |
| `hash` | `Option(Text)` | The hash, without `#` | `Some("top")` |

At `/search?tag=a&tag=b`, `route.query` is `{"tag": "b"}` and `route.query-all` is `{"tag": ["a", "b"]}`.

- A `slot` named `route` cannot be declared ([E0115](../errors/reducers.md#e0115)).
- A `Route` written in the program may leave out `query-all`, which then holds each value of `query`. It needs every other field ([E0214](../errors/types.md#e0214)).

## 3.1.6 Redirects {#redirects}

`->>` moves the app to the target when a path that matches the pattern is opened. The first URL does not stay in the history of the browser.

```kumiki
tile Items = page(heading("Item " + route.params.get-or("id", "")))
tile Help  = page(heading("Help " + route.path))

app Shop
    caps   = []
    routes = {
        "/"          ->> "/items/1",
        "/old/:id"   ->> "/items/:id",
        "/docs/*"    ->> "/help/*",
        "/items/:id" -> Items,
        "/help/*"    -> Help
    }
    init   = []
```

| In the target | Meaning |
|---|---|
| `:name` | The text that the segment of the same name matched |
| `*` | All that the `*` of the pattern matched |
| `?` or `#` | The query or the hash of the target. Those of the first URL are not carried over |
| text that does not start with `/` | A [relative path](./navigation.md#paths) from the first path |

- A target that matches the pattern of another redirect is redirected again.
- A `:name` or `*` that the pattern does not have is [E0125](../errors/routes.md#e0125).
- The target is a path of this app. The URL of another site is [E0125](../errors/routes.md#e0125). Use a [`link`](./navigation.md#link) to lead to another site.
- Redirects between fixed paths that come back to the start are [E0010](../errors/routes.md#e0010). A cycle that shows only when the app runs, more than 20 redirects in a row, and a redirect that leaves for another site are cancelled as the app runs, and the path is shown as if there were no redirect. The reason is written to the console.
