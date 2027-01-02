# Routing

Kumiki routing **assumes an SPA**. It is based on the **History API**, not hash routing. The server statically returns the same HTML, and the client runtime resolves the route.

## 3.1 Declaring Routes

Routes are declared in the `routes` field of `app`.

```kumiki fragment
app TodoApp
    caps   = [nav.push, nav.replace, nav.back]
    routes = {
        "/"                -> Home,
        "/todos"           -> TodoList,
        "/todos/:id"       -> TodoDetail,
        "/todos/:id/edit"  -> TodoEdit,
        "/settings/*"      -> Settings,
        "/404"             -> NotFound
    }
    init   = []
```

### 3.1.1 Path Segment Types

| Syntax | Meaning |
|---|---|
| `/static` | Static segment |
| `/:name` | Parameter (one segment) |
| `/*` | Wildcard (everything remaining) |
| `/?query` | Note: queries are handled separately. Do not write them in the path |

A parameter's value is its segment percent-decoded: `/todos/a%2Fb` gives `id = "a/b"`, and `/todos/%E3%81%82` gives `id = "あ"`. A segment that is not valid percent-encoding, such as one with a `%` not followed by two hex digits (`/todos/100%`) or with escapes that do not spell UTF-8, still matches the parameter and is kept as written, none of its escapes decoded: `id` is `"100%"`. A URL is user input, so such a path renders its route; it does not fall to `/404`. The query is decoded escape by escape instead ([§3.7](#_3-7-query-parameters)), so `?q=%41%` gives `q = "A%"` where the segment `%41%` stays `"%41%"`, and an escape there that does not spell UTF-8 becomes `�` (U+FFFD). A static segment is never decoded either. It matches the path's segment as written, or as the URL parser writes it in a path, so `"/ja/概要"` matches `/ja/%E6%A6%82%E8%A6%81` while `"/about"` does not match `/%61bout`. `route.path` ([§3.2](#_3-2-current-route-state)) is the path the router holds, never decoded. Both routers hold it as the URL parser writes it: under `history` that is `location.pathname`, which the browser has already percent-encoded, and under `memory` a pushed path is resolved the same way (§3.3.4), so `/todos/あ` is held as `/todos/%E3%81%82` under either, and by `renderToString` on the server.

### 3.1.2 Match Order

1. More specific routes take precedence (static > parameter > wildcard)
2. At equal specificity, **definition order** wins (so behavior does not change under parallel development)

Specificity is compared segment by segment from the left: at the first segment where two patterns differ in kind, the static one beats the parameter, and the parameter beats the wildcard. `"/todos/new"` therefore takes `/todos/new` even when `"/todos/:id"` is written above it, and `"/todos/:id"` takes `/todos/42` ahead of an earlier `"/todos/*"`. Redirect entries ([§3.10](#_3-10-redirects-static)) are ranked in the same table as the routes that render: the first entry in this order that matches the path owns it, so `"/todos/new" -> NewTodo` renders even when `"/todos/*" ->> "/"` is written above it. The same order picks the entry inside a `sub-routes` map ([§3.6.3](#_3-6-3-matching-rules)), redirects included. Server rendering (`renderToString`) picks the rendered route by this order only when it is handed the routing module; without it, the path is compared to each declared pattern as the URL parser writes that pattern in a path (§3.1.1). The redirects are resolved before the route is picked ([Runtime §10.6.1](./runtime.md#_10-6-1-ssr)): with the routing module, every redirect [§3.10](#_3-10-redirects-static) describes; without it, only a redirect whose pattern is the path as written, so a parameter, a wildcard or a `sub-routes` redirect does not apply there.

### 3.1.3 `/404` Is Reserved

`/404` is the fallback used **when no route matches**. `"/404" -> X` in `app.routes` makes `X` that page. An app that leaves the entry out shows a built-in page there, a heading and a link to `/`:

```kumiki snippet
page(heading("Not found"), link(to="/", text="Home"))
```

The link is there when some entry of `app.routes` takes `/`: a tile, a redirect or a wildcard. In an app whose routes all sit elsewhere it would lead back to this page, so the page is the heading alone.

The built-in page is drawn as these tiles are anywhere else, so the app's theme styles it, and it is the page in every place a declared one would be: under the history and the memory router, in server rendering, and under a hydrated page. The route it shows is `/404` as well, with `route.path` the path that was asked for, so `route.enter("/404")` fires with no entry declared ([§3.4](#_3-4-route-lifecycle)). It is no tile of the program: no `ui.*` or `tile.*` subscription names it, a program's own tile called `NotFound` included. To change anything about it, declare `/404`. The key is written `"/404"`: one that spells it another way, such as `"/404/"`, is E0001 (`404-spelling`).

An app that has **one page**, at `/`, and nothing that moves off it (no `link`, no navigation effect, no `nav.*` capability) shows that page at every path instead. It has no other page a path could have meant, and it is what a widget embedded in a page of someone else's site is. Every path is then matched by the route at `/`: `route.pattern` is `"/"` and `route.path` is the path that was asked for, so `route.enter("/")` fires wherever the app opens, and `/search?q=tea` is that page with `q` in its `route.query`. A `route.*("/404")` reducer tells the paths no route matches from `/`, so an app that has one shows the built-in page. Working example: [67-one-page-reads-its-url](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/67-one-page-reads-its-url.kumiki).

`kumiki build` leaves the router out of an app that shows one tile at every path, whether it has one page or declares `"/404"` with the tile of `"/"`, as long as nothing in it asks where it is. An app that reads the `route` slot ([§3.2](#_3-2-current-route-state)) in a page, a reducer or a `fn`, or has a `route.*` reducer, ships the router, which is what reads the URL.

A declared fallback renders a tile, so `X` is a tile and **`/404` may not be a redirect**. `"/404" ->> "/"` is [E0001](./errors.md#e0001-404-is-redirect-404-in-sub-routes-404-spelling-no-route) (`404-is-redirect`), reported at the redirect:

```kumiki invalid
tile Home = column(text("h"))
app M caps=[] routes={"/" -> Home, "/404" ->> "/"} init=[]
```

To send paths no route matches to another page, redirect a wildcard instead: `"/*" ->> "/"` owns every path that no more specific entry owns ([§3.1.2](#_3-1-2-match-order), [§3.10](#_3-10-redirects-static)).

`/404` is also where the app opens when the route it mounts at cannot be resolved: when something throws while the router reads the location, follows its redirects ([§3.10](#_3-10-redirects-static)) or matches the path — such as a redirect under the history router in a sandboxed frame, whose opaque origin makes the browser refuse every `history.replaceState` with a `SecurityError` (§3.3.4). The route is `/404` at the location the router read last, its query and hash included, as for a path no route matches; when reading the location is what threw, no path was read, and it is `/404` at `/`. The mount goes on from there: `mount` does not throw, `app.init`, `app.start` and the `/404` page's `route.enter` run as on any other route, and the router follows the moves after it. A move off the page runs its `route.leave` and the next route's `route.enter`, even when the path it lands on is the one the page is at. What threw is reported as a panic is, to `console.error` (`[kumiki] error in route "/old": …`) and to `app.error` ([Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)), under `category: "route"` and with a `location` naming the location read (`route "/old"`, or `route` when none was). It is reported once the app has rendered the `/404` page, so a navigation an `app.error` reducer emits moves the app on from there. In the sandboxed frame above every write to `history` throws, `pushState` as well as `replaceState`, so the app moves on without its URL, and the `navigate` or `navigate-replace` the reducer emits answers `err` ([§3.4](#_3-4-route-lifecycle)). Such a host mounts with the memory router (§3.3.4). No dispatch is under way while the report is made, so a `panic` step is recorded only on an episode the host's episode logger has open then, and `episode-id` is otherwise `None`, as for a throw in an `app.init` entry's key ([Lifecycle §7.2.3](./lifecycle.md#_7-2-3-the-app-error-reducer)). A `mount` that throws before the app has rendered the page, as one does for an `app.start` reducer that throws past its body, never puts it there: what threw resolving the route is then reported to `console.error` alone.

`/404` belongs to `app.routes` alone. A `sub-routes` map ([§3.6.2](#_3-6-2-child-route-map)) has no `/404` of its own, and no sub-route is matched against `/404`, so an entry written there is never used, whether it names a tile or redirects. It is E0001 (`404-in-sub-routes`), reported at the entry. A child path that no sub-route matches renders the sub-route tile at the parent's own path if there is one, or else the app's `/404` ([§3.6.3](#_3-6-3-matching-rules)). Under a `"/404/*"` parent that own path is `/404`, so the paths it matches and no sub-route does fall through to the app's `/404` as well.

### 3.1.4 A Route Target Takes No Argument

A route entry names a tile and gives it nothing, so **the tile it names may not declare `in=`** — one that does is [E0213](./errors.md#e0213-call-arity-mismatch), reported at the entry.

```kumiki invalid
tile Panel in=Text = column(text($1))
app M caps=[] routes={"/" -> Panel, "/404" -> Panel} init=[]
```

The same holds for a sub-route target ([§3.6.2](#_3-6-2-child-route-map)), and therefore for whatever `route-outlet` renders — the outlet shows the matched sub-route target, which is entered the same way.

There is nothing a target would need the argument for: the route being rendered is in the standard `route` slot ([§3.2](#_3-2-current-route-state)), which every tile can read. A tile that takes an input stays callable from a tile body — `column(Panel("a"))` is unaffected; it is the route position alone that supplies none.

### 3.1.5 What a Route Target Renders

A target's body is any tile body ([§1.7.1](./language.md#_1-7-1-syntax)), so it may come to a list (a `for`), or to nothing (a `when` that does not hold). The page takes one node from the route, and so does a `route-outlet`, so **a target whose body may come to anything but one node is placed there in a `box`**: the route renders `box(Items)` in place of `Items`.

```kumiki
slot xs : List(Text) = ["a", "b"]
tile Items = for x in xs text("item " + x)
app M caps=[] routes={"/" -> Items, "/404" -> Items} init=[]
```

What is asked is what the body *may* come to, so the `box` is there whatever the body comes to at the moment: a list that empties leaves the page an empty `box`, and `if c then Items else text("none")` keeps its `box` when `c` turns. A `for` and a `when` may come to a list or to nothing; an `if` or a `match` does when any arm does; a call of a program's tile does when that tile, or the `error-boundary` fallback that may replace it, does. The target's own `error-boundary` fallback counts the same way: a target whose body is one node is still placed in a `box` when that fallback may come to a list or to nothing. Every other target is one node, and is placed as it is. The `box` is no part of the target: `tile.mount(Items)` ([§7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)) is about the nodes `Items` renders, as it is in `column(Items)`. A target that wants a layout around its list writes the container itself, `column(for x in xs …)`.

---

## 3.2 Current Route State

The runtime provides the standard slot `route`, of type `Route`, and keeps it at the route being rendered. A program reads it and does not declare it ([E0115](./errors.md#e0115-reserved-slot-name)).

The `Route` type is [provided by the standard library](./stdlib.md#_2-1-3-domain-types-provided-by-the-standard-library) — a program names it and does not declare it ([E0231](./errors.md#e0231-reserved-type-name)):

```kumiki fragment
type Route = {
    path: Text,                # "/todos/abc-123"
    pattern: Text,             # "/todos/:id"
    params: Map(Text, Text),   # {"id": "abc-123"}
    query: Map(Text, Text),    # ?foo=bar&baz=1 → {"foo":"bar","baz":"1"}
    hash: Option(Text)         # #section
}
```

Referencing it from a tile:

```kumiki snippet
tile TodoDetail = column(
                    heading("Todo " + route.params.get-or("id", "?")),
                    ...)
```

The slot has this type wherever it is read — a tile, a reducer, a `fn`, a test, and the `slots` that `run-reducer` answers — and so does [`$route`](#_3-4-route-lifecycle) in a `route.enter` / `route.leave` / `route.error` reducer. A field the type does not have, such as `route.parms`, is [E0108](./errors.md#e0108-undef-member), and `depth := route.path` into an `Int` slot is [E0201](./errors.md#e0201-type-mismatch). The checker types both from the standard library's definition of `Route`. A [prefetch](#_3-8-prefetch) target on another trigger reads `$route` with no declared type: on its own trigger it is empty ([§3.4](#_3-4-route-lifecycle)).

---

## 3.3 Route Transitions

### 3.3.1 The link Element (recommended)

```kumiki fragment
tile Nav = row(
             link(to="/")        {text: "Home"},
             link(to="/todos")   {text: "Todos"},
             link(to="/settings"){text: "Settings"})
```

`link` automatically uses the `nav.push` capability (implicitly). Unlike `<a href>`, it does not trigger a full reload.

A path built from values is written as a template, with the values in `params`, and a query string in `query`:

```kumiki snippet
link(to="/todos/{id}", params={"id": todo.id.show}, query={"tab": tab}) {text: "Open"}
```

Both are `Map(Text, Text)`, and read as a `navigate`'s are ([§3.3.3](#_3-3-3-dynamic-path-construction)).

`to` names a path **this app serves**, and `check` warns of one that no route matches, as far as it is written ([W0233](./errors.md#w0233-unmatched-path-warning)). A target on another origin — `https://example.com/docs`, or a `mailto:` / `tel:` URL — is one the router cannot serve: only a same-origin URL can reach `history.pushState`. Such a link is not intercepted at all; the browser keeps the click and navigates it exactly as an `<a href>` would. `external` ([stdlib §2.3.2](./stdlib.md#_2-3-2-text-elements)) is how a link *says* it leaves the app, and additionally opens it in a new browsing context — it is not what makes an off-origin link work. An absolute URL to this origin (`http://localhost:3000/todos`) is same-origin, so the router takes it rather than the browser, and under either router moves to the path, query and hash it names (`/todos`). One that names the page's scheme but no host, `http:b` on an `http:` page, is a relative `b` to the URL parser, so it resolves against the current location as a relative `to` does: on `/docs/intro` it goes to `/docs/b`. A target is on another origin when it names a scheme or a host of its own and, read as the browser reads an `href` in the page — against the document's base URL, which a sandboxed frame's `about:srcdoc` takes from its parent — leads to an origin other than the page's: `//example.com/docs` and `/\example.com/docs` name the host `example.com`, and `http:b` on an `https:` page names the host `b`. In a sandboxed frame, whose origin is opaque, every such target is on another origin. No link leads to a scheme other than `http:`, `https:`, `mailto:`, `tel:` and `sms:`, such as `javascript:`, to a target that names an origin but is no URL, such as `http://[`, or where its `params` fill a segment with `.` or `..` ([§3.3.3](#_3-3-3-dynamic-path-construction)). Such a link is rendered without an `href`, in the page and in [served HTML](./runtime.md#_10-6-1-ssr), so a modified click, "open in new tab" and a page whose script has not run have nothing to follow. A click on it does nothing, and the runtime says why on `console.warn`.

A `to` that is not a path — `?page=2`, `#faq`, `install`, `../guide`, or `""` — is relative. It resolves against the current location by the URL standard, as a browser resolves an `href` on a page with no `<base>`: on `/docs/intro`, `?page=2` goes to `/docs/intro?page=2`, `#faq` to `/docs/intro#faq`, `install` to `/docs/install`, `../guide` to `/guide`, and `""` to the path and query already shown, without the hash. A `path` given to `navigate` / `navigate-replace` (§3.3.2) resolves the same way. One that resolves to a path beginning `//` goes to that path of this app: on `/docs/intro`, `.//x` goes to the path `//x`, not to a host `x`. A path (`/docs`) is not resolved against anything, but it is held as the URL parser writes it, as every target is (§3.1.1). `#faq` on the page already shown is an in-page jump, which scrolls to the element it names rather than switching routes ([§3.9](#_3-9-scroll-restoration)).

The router resolves against the current location, never the document's base URL. The page `kumiki build` writes has `<base href="/">`, or the path of `--base` ([§3.3.5](#_3-3-5-base-path)), so a relative link's own `href`, which the browser shows on hover and follows for a modified click or "open in new tab", resolves against that instead: on `/docs/intro`, a plain click on `install` goes to `/docs/install`, and the `href` names `/install`. Under the memory router the `href` resolves against the host page's URL. Write a path where the two must agree.

### 3.3.2 Writing It as an effect

To transition from a reducer, emit an effect:

```kumiki fragment
reducer save  on=ui.click(SaveBtn)
              do= emit persist(todos)
                  emit navigate({path: "/todos", params: {}})
```

Built-in effects — their signatures; a program emits them without declaring them ([E0234](./errors.md#e0234-reserved-effect-name)):

```kumiki fragment
effect navigate         cap=nav.push     in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}    out=Unit
effect navigate-replace cap=nav.replace  in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}    out=Unit
effect navigate-back    cap=nav.back     in=Unit                                                                             out=Unit
```

A `path` is a target as a link's `to` is ([§3.3.1](#_3-3-1-the-link-element-recommended)), under either router: one on the page's origin is the router's, with or without `external`, and the effect moves the app to the path, query and hash it names, as a link to it does. A template written as one of this app's paths stays one whatever its `params` hold: `{path: "/{team}/{user}", params: {team: "", user: "evil.com"}}` goes to the path `//evil.com` of this app, not to the host `evil.com`.

A target on another origin leaves the app only when the effect says so with `external: true`. A link the browser follows has a visitor's click behind it; a `navigate` runs whatever path a reducer computed, which may come from what a visitor sent, such as a `?next=` after sign-in. Without `external`, such a target is refused: nothing navigates, and the effect's `err` has a `message` naming the target's origin, or its scheme where it has none (`"https://example.com" is outside this app; add external: true to follow it`). `external: true` on a target taken from what a visitor sent makes the app an open redirect, so write it where the app means to send visitors to that target.

With `external: true`, the router does not move and the browser takes the target, under either router: `navigate` calls `location.assign` and `navigate-replace` calls `location.replace`. A target that loads another document, such as an `https:` URL, unloads the app rather than moving it between its routes, so no `route.leave` reducer runs and no leave guard holds the move ([§3.5.2](#_3-5-2-leave-guard)), as for a link the browser follows; `navigate` adds a history entry for it and `navigate-replace` replaces the current one. A `mailto:`, `tel:` or `sms:` target loads no document: the browser hands it to another application, the app stays where it is, and no history entry is added. A browser may ignore one with no user activation behind it, as when an `http.ok` reducer emits it, and the effect still answers `ok`. Under the memory router the document is the one the app is embedded in — the frame of an iframe, the host page of a Web Component — as for a link in it.

A target no link is followed to is refused with or without `external`: a scheme other than `http:`, `https:`, `mailto:`, `tel:` and `sms:`, such as `javascript:` or `data:` (`"javascript:" is a scheme this runtime does not navigate to`), or a target that names an origin but is no URL, such as `https://exa mple.com/x`. The `message` names the scheme rather than the whole target, and shows a target that is no URL cut at 200 characters.

A standard effect takes no `policy` and no `retry`. A move that needs one, such as a search page's address written as the visitor types, is an effect of the program's own on `nav.push` or `nav.replace` ([Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)). Working example: [navigation-with-a-policy](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/navigation-with-a-policy.kumiki).

### 3.3.3 Dynamic Path Construction

```kumiki snippet
emit navigate({path: "/todos/{id}", params: {"id": todo.id.show}})
```

Each `{name}`, wherever and however often the path names it, is replaced by the entry of `params` with that name, percent-encoded so that it stays in the one path segment it is written in: with `params: {"id": "a/b"}`, `"/todos/{id}"` goes to `/todos/a%2Fb`, which matches the route `/todos/:id` with `route.params` holding `a/b` again. A value joined with `+` is read as part of the path instead, so an `a/b` there names another route.

No encoding makes `.` or `..` the name of a segment, as for a request ([HTTP §6.1.2](./http.md#_6-1-2-standard-effect)): the browser drops the first, and takes the second out of the path together with the segment before it. So a target whose `params` fill a segment with one leads nowhere, under either router and with or without `external`: the effect's `err` has the `message` `{id} is "..", which names no path segment`, and a `link` is rendered without an `href` (§3.3.1).

A `{name}` with no matching entry is left in the path as written. Where both are literals, `check` warns of it ([W0223](./errors.md#w0223-unfilled-path-param-warning)).

`query` becomes the query string: each entry is URL-encoded and appended to the path, after a query string the path already has and before its hash. A `link`'s `to`, `params` and `query` ([§3.3.1](#_3-3-1-the-link-element-recommended)) and a request's `url`, `params` and `query` ([HTTP §6.1.2](./http.md#_6-1-2-standard-effect)) are read the same way. A space is written `+` in it, as a form writes one, but `%20` in the query of a `mailto:`, `tel:` or `sms:` target, since what opens one shows a `+` as it is. For any other URL, such as an `image`'s `src`, `.url-encode` ([Standard Library §2.2.6](./stdlib.md#_2-2-6-text)) writes a value as one segment.

### 3.3.4 Router source: `history` vs `memory`

By default the runtime reads and writes the **ambient document** location/history: `mount(app, el)` resolves the initial route from `location.pathname` and `navigate` / link clicks to a target on the page's origin call `history.pushState` / `replaceState`. This is correct for an app served at a real origin.

In an **embedded or sandboxed host** — the docs playground `<iframe srcdoc sandbox="allow-scripts">`, a Web Component, any embed where the Kumiki app does not own the top-level URL — there is no real path (the initial match would be `/404`, which in an app of more than one page is not the page it opens on) and the origin is opaque (`history.pushState` throws `SecurityError`). For those, mount with the **memory router**:

```js
mount(app, el, { router: "memory", initialPath: "/" }); // initialPath optional, defaults to "/"
```

The memory router holds the current path in memory: the initial route resolves from `initialPath` (not `location`), and `navigate` / `navigate-replace` / `navigate-back` / link clicks update that in-memory path and re-render without touching `history.*`. A link to another origin, or a `navigate` to one with `external: true`, leaves the page under this router too (§3.3.2). Path params, query, redirects (`->>`), the `/404` fallback, and a relative target ([§3.3.1](#_3-3-1-the-link-element-recommended)), which resolves against the in-memory location, all behave identically — only the *source* of the location changes. A path with a space or a non-ASCII character is held percent-encoded under both routers, as the URL standard resolves it: `initialPath` and every pushed target go through the URL parser, as the browser puts `location.pathname` through it (§3.1.1). `router: "history"` remains the default, so apps served at a real origin are unaffected. The embedding seams expose it: the auto-mounting bundle reads `globalThis.__kumikiMount` (e.g. `{ router: "memory" }`) before mounting, and `defineKumikiElement(tag, app, { router: "memory" })` forwards it to the Web Component.

### 3.3.5 Base path

An app can be served under a path of its origin rather than at the root: a project site at `https://name.example/my-app/`, or one app among several on a host. That path is the app's **base path**. A program does not write it: its routes, its links and its `navigate`s are paths below it, so the same source runs under any base.

The base is given where the app is built or mounted:

| Where | How |
|---|---|
| `kumiki build`, `kumiki dev` | `--base /my-app/` ([Runtime §10.8](./runtime.md#_10-8-build)) |
| The Vite plugin | Vite's own `base`, or the plugin's `base` option over it ([Runtime §10.8.1](./runtime.md#_10-8-1-vite-plugin-kumikijs-vite)) |
| `compile(source, options)` | `base: "/my-app/"` |
| `mount`, `hydrate`, `defineKumikiElement`, `renderToString`, `globalThis.__kumikiMount` | `base: "/my-app/"`, over the one the app was built with |

The slashes at its ends may be left out. A full URL, as Vite takes for a CDN, says where the assets are and not where the page is, and a relative base (`""`, `"./"`) names no path, so with either the app is at the root, as it is with no base.

With the base `/my-app/`:

- A page at `/my-app/todos/7` matches the route `/todos/:id`, and `route.path` is `/todos/7`. `/my-app` and `/my-app/` are both `/`.
- `link(to="/about")` has the `href` `/my-app/about`, which is where a click, a new tab and a copied address lead. A `navigate` to `/about`, and a redirect to it, put `/my-app/about` in the address bar. `external` does not change this: `link(to="/manual.pdf") {external: true}` leads to `/my-app/manual.pdf`.
- No path a program writes leads out of the base: `/../x` is `/x` of the app, as it is at the root of an origin.
- The base is compared as written, letter case included. `/my-apple` is not below `/my-app/`.

**A path outside the base is not the app's.** Only a full URL names one. A link to one (`https://name.example/other/`) is left to the browser as a link to another origin is, and a `navigate` to one needs `external: true` ([§3.3.2](#_3-3-2-writing-it-as-an-effect)); the `message` of its `err` names the origin and the path. An app that opens on a page outside its base shows its `/404` page, with `route.path` at `/`, and the runtime reports `"/other/x" is outside "/my-app/", the base path of this app` as a panic of the category `route`. Back or Forward to such a page leaves the app at the route it shows, and a relative target followed from there resolves against that route.

An app that shows one page at every path ([§3.1.3](#_3-1-3-404-is-reserved)) has no page outside its base. Embedded in one, as a widget is in a page of someone else's site, it is at `/`, and nothing is reported.

Under the memory router, `initialPath` and the path held in memory are below the base, as `route.path` is; the base is only in the `href` of a link.

The base is about routes. The URL of an image, a stylesheet or an HTTP request is read by the browser as it is written, so `image(src="/logo.png")` asks for `/logo.png` of the origin. Write `image(src="logo.png")` for a file beside the app: the page of `kumiki build --base` and of `kumiki dev --base` has `<base href="/my-app/">`, against which the browser resolves it on every route.

The server answers every path below the base with the app's page, as it does for an app at the root; on a host that serves a `404.html` for a path it has no file for, a copy of `index.html` under that name does it.

---

## 3.4 Route Lifecycle

Events fired on route switches:

| Event | Timing |
|---|---|
| `route.leave(pattern)` | Just before leaving the old route |
| `route.enter(pattern)` | Just after entering the new route |
| `route.error(pattern)` | A tile of that route threw while rendering ([Lifecycle](./lifecycle.md#_7-1-list-of-lifecycle-events)) |

**`pattern` names a declared route.** It is the key of an entry that renders a tile (`->`, not `->>`), in `app.routes` ([§3.1](#_3-1-declaring-routes)) or a `sub-routes` map ([§3.6.2](#_3-6-2-child-route-map)), and it is compared to those keys as written — it is not matched against the path. `route.enter("/todos/:id")` fires for the route declared as `"/todos/:id"`, whatever the id; `route.enter("/*")` would fire only for a route declared as `"/*"`, not for every route. A pattern that names no such key — a typo, a glob, or the key of a `->>` redirect, which the router follows before any route is shown — would never fire, and `kumiki check` reports it at the pattern ([E0228](./errors.md#e0228-undef-route-pattern)). A `sub-routes` key the router never reaches, because an entry of `app.routes` takes every path it matches ahead of its parent ([§3.6.3](#_3-6-3-matching-rules)), is declared but never shown: `kumiki check` warns at the key instead ([W0218](./errors.md#w0218-shadowed-sub-route-warning)) and names the reducers that subscribe to it when no other entry declares that key.

**A route is matched under a chain of patterns**: its top-level pattern, then — when that route's tile declares `sub-routes` — the sub-route pattern it matched below it, the parent's default child included ([§3.6.3](#_3-6-3-matching-rules)). At `/settings/account`, with `"/settings/*" -> SettingsLayout` and the layout's `"/settings/account" -> AccountSettings`, the chain is `"/settings/*"`, `"/settings/account"`. A sub-route keyed like its parent (`"/docs/*"` in the map of `"/docs/*"`) is the parent's own pattern, and the chain holds it once. Every event fires for every pattern of the chain: `route.enter` for the parent and then its sub-route, `route.leave` for the sub-route and then its parent, and the reducers on one pattern in definition order. Each of them gets the same `$route`, whose `pattern` is the top-level one ([§3.2](#_3-2-current-route-state)). Once one of them moves the app with a `navigate` or `navigate-replace` it emits, the rest of that event's reducers do not run, whatever the navigation's path, a query or hash change on the route included: the navigation replaces the move they were fired for and fires its own move's events, if it has any, instead, so the move they were fired for does not scroll ([§3.9](#_3-9-scroll-restoration)). Short of that, one that throws past its body, such as in the dispatch of what it emitted or as a host's episode logger records it, does not keep the next one from running, and the move goes on as it would have: a dialog a leave guard's `confirm` opened still holds it ([§3.5.2](#_3-5-2-leave-guard)), and otherwise the app enters the route, scrolls as [§3.9](#_3-9-scroll-restoration) says and renders it. What they threw is handed on once the move has been held or made, as the one throw or as one `AggregateError` holding each in the order they ran. Where a `navigate` or `navigate-replace` effect started the move, or `navigate-back` under the memory router, it becomes that effect's `err`, whose `message` names each throw. Otherwise it leaves the listener that started the move: the one that followed a link, answered Back or Forward (as the browser answers `navigate-back` under the history router), or took the Yes of a leave guard's dialog. A held move is made by that Yes, so what its `route.enter` reducers threw leaves the Yes's listener wherever the move started. A move that waited for the browser to return to the page shown ([§3.5.2](#_3-5-2-leave-guard)) answers its effect once it has been made, or once another has taken its place, and what a link's threw is then reported as an unhandled rejection. A browser that refuses to write the move to the history, as it does in a sandboxed frame or past its limit on such writes, stops none of this either: the route has been left by then, so the app enters the other one with the URL as it was, and the refusal is handed on with the rest. The initial route's `route.enter` reducers all run before `mount` throws what they threw, which it does without its own first render; a mount's `tile.mount` reducers likewise all run before theirs leaves it ([Lifecycle §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)).

A navigation to another path is a switch, and fires both events in that order: `route.leave` for every pattern of the route being left, then `route.enter` for every pattern of the one being entered. That holds when the two share a pattern. Moving from `/todos/1/edit` to `/todos/2/edit` leaves todo 1 and enters todo 2, and switching child under a `sub-routes` parent leaves the old child and the parent, then enters the parent and the new child. A navigation that stays on the path already shown is not a switch: it stays on the route, so `route.leave` does not run and a leave guard (§3.5.2) never asks. If its target has a hash and keeps the query too (`#faq` on `/docs`), it is an in-page jump ([§3.9](#_3-9-scroll-restoration)): it updates `route.hash` and runs no `route.enter`. Back or Forward between two entries that differ only in the hash runs no `route.enter` either. Otherwise (the query changes, a link or effect drops the hash, or the URL already shown is followed without a hash) it still updates the `route` slot and runs `route.enter` again for the chain with the new `$route`, so a reducer that loads from `$route.query` sees the new query. The initial route fires only `route.enter` as well, for every pattern of its chain, since there is nothing to leave. A `navigate` emitted while the app starts, by `app.init` or by an `app.start` reducer, is a navigation from the initial route, made before that `route.enter` has run. One that runs `route.enter` itself takes its place, and the initial route's does not run after it; an in-page jump, or a navigation a leave guard holds, leaves it to run. A render that panics with no `error-boundary` to catch it fires `route.error` for every pattern of the route being shown, the parent first, and each reducer's `$event.pattern` is the pattern it names ([Lifecycle §7.5](./lifecycle.md#_7-5-404-and-error-pages)).

```kumiki fragment
reducer loadTodoOnEnter
    on=route.enter("/todos/:id")
    do= todos[$route.params.get-or("id", "")] := Loading
        emit loadTodo($route.params.get-or("id", ""))

reducer cleanupOnLeave
    on=route.leave("/todos/:id")
    do= editing := None
```

`$route` is a bind representing the new (or old) route.

**`$route` is bound on the route lifecycle path and on the prefetch path, and nowhere else.** The runtime fills it into the payload of a `route.enter` / `route.leave` / `route.error` reducer, and into the payload it fires the reducer a link names as its [prefetch](#_3-8-prefetch) target with. A test hands a `route.enter` / `route.leave` / `route.error` reducer the route it seeds ([Testing §8.2.5](./testing.md#_8-2-5-the-route-slot)), and a prefetch target on another trigger none, since a test fires it on that trigger. Reading it from any other reducer is [E0119](./errors.md#e0119-route-bind-out-of-scope): the payload has no route in it, so every field off it reads `undefined` rather than failing. What a reducer outside those wants is the [`route` slot](#_3-2-current-route-state) — the runtime maintains it, it holds the current route, and every layer can read it.

The check reads that as a property of the *reducer*, because a reducer has one trigger: a prefetch target is exempt by name. So a reducer that is both a prefetch target and triggered some other way may read `$route` on either path, and gets an empty one on the trigger the prefetch did not fire. Naming a reducer in `prefetch` is what turns the check off for it.

---

## 3.5 Guards

Cases where you want to block a route transition (unsaved changes, not logged in, etc.).

### 3.5.1 enter Guard

Emitting `emit navigate-replace(...)` inside a `route.enter(pattern)` reducer is treated as a redirect.

```kumiki fragment
reducer requireAuth
    on=route.enter("/admin/*")
    do= if session == SignedOut
        then emit navigate-replace({path: "/login", params: {}, query: {}})
```

Once the guard has redirected, the rest of the chain's `route.enter` reducers do not run ([§3.4](#_3-4-route-lifecycle)), so a loader on `route.enter("/admin/users")` does not run on the way to `/login`.

**A guard on the first route sees no answer.** The app enters it in the same turn as it starts, right after `app.start` ([Lifecycle §7.1.1](./lifecycle.md#_7-1-1-app-start)). No effect has answered by then, not even a `storage.read` in `app.init`, and a slot cannot start from storage. So the guard sees the initial values and what an `app.start` reducer wrote. A page hydrated from a server is the exception for what the server's `app.init` loaded ([Runtime §10.6.2](./runtime.md#_10-6-2-hydration)). Reading the browser's storage does not belong there: the server has none, so the read answers `.err` on it, and hydration does not run `app.init` again. An `app.start` reducer, which only the browser runs, is the place for it.

A slot that is filled from storage therefore needs a value for "not known yet", apart from the one for "there is none". With `session : Option(SessionId) = None`, a guard on `session.is-none` sends every signed-in visitor to `/login` on every reload. [§3.11](#_3-11-example-routing-with-authentication) shows the three states, and what to do once the answer is there.

### 3.5.2 leave Guard

When you want to stop a transition if there are unsaved changes:

```kumiki fragment
slot dirty : Bool = false

reducer guardEdit
    on=route.leave("/todos/:id/edit")
    do= if dirty
        then emit confirm({title: "Discard changes?", onYes: continueLeave, onNo: stayHere})
        else ()
```

`confirm` is a standard effect (→ [Standard Library](./stdlib.md)) that delivers the answer to a separate reducer. See [Lifecycle](./lifecycle.md) for details.

A guard holds the move, not the rest of the chain: every `route.leave` reducer of the route being left runs in the same pass, the guard and the others, the parent's included. So after No the route is still shown, and what those other reducers wrote stays.

While the dialog is open the move is **held**: the route being left stays on screen, and the `route` slot and `route.enter` wait. The answer's reducer runs first; then Yes completes the move, and No gives it up and leaves the history as it was: the same entries, at the one of the route still shown. They do so even when that reducer throws past its body, and what it threw is handed on after that, out of the button's listener with what the move's `route.enter` reducers threw ([§3.4](#_3-4-route-lifecycle)). Only the dialog of a `confirm` one of the move's leave guards emits holds and settles the move. A dialog another reducer opens holds nothing, whether it opens after the guards or while they run (such as an `app.error` reducer's, or one a `tile.mount` reducer opens in the render after a `route.leave` reducer): its answer runs `onYes` or `onNo` and moves nothing. When two of the guards' dialogs open, the first answer settles the move and the other closes unanswered. The dialog is the runtime's own even when the host has registered a `notification.show` provider ([Standard Library §2.5](./stdlib.md#_2-5-standard-capabilities)).

**A held move has written nothing to the history.** While the dialog of a link, a `navigate` or a `navigate-replace` is open, the URL is still that of the route shown, and Yes writes the one entry the move is about. Back and Forward have already moved the browser when the app hears of them, so the URL is the one they lead to: Yes keeps the browser there, and No returns it, over as many entries as it had moved. A browser takes a moment to return, and a navigation the app emits meanwhile waits for it. Only where a script other than the app's has pushed an entry, or replaced the state of one, can the page shown be out of reach, in a browser without the Navigation API: No then puts the URL of the route still shown in place of the one the browser is at. Working example: [leave-guard-keeps-history](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/regressions/leave-guard-keeps-history.kumiki).

Only an open dialog holds the move. A guard's `confirm` can open none: the capability check refuses it ([Runtime §10.4.2](./runtime.md#_10-4-2-capability-check)), the host installed no `confirm` ([Runtime §10.4.1](./runtime.md#_10-4-1-acceptance)), or the host's episode logger throws as it records the request starting ([Runtime §10.4.5](./runtime.md#_10-4-5-delivery-of-results)). Such a `confirm` is reported as those sections say and holds nothing, so when no guard's dialog opens the move goes on as if the guards had not asked, and neither that `confirm`'s `onYes` nor its `onNo` runs. Another guard's dialog that does open holds the move as usual. A dialog an `app.error` reducer the report fires opens holds nothing, as above: the move goes on as it would have without it.

A navigation that arrives while a move is held replaces it: the held move is dropped, and a dialog still open closes unanswered (neither `onYes` nor `onNo` runs). The new navigation starts from the route still shown: a relative target resolves against it, and its entry stays in the history unless a `navigate-replace` replaces it. A `navigate-replace` that replaces a held link or `navigate` takes the entry that move would have added instead. To another path, the new navigation leaves the route still shown, so that route's leave guards run again. To the location still shown (its path, query and hash), it only withdraws the held move: the route was never left, so no guard runs, `route.enter` does not run again and no entry is added. `navigate-back` withdraws a held link or `navigate` the same way, since the page before the one it leads to is the page shown. The browser's own Back leaves the route still shown for the entry before it, which its guards ask about in turn. A navigation the answer's own reducer emits replaces the move the same way, after that reducer has run, and the answer then settles nothing. A navigation the guards themselves emit replaces the move too, whatever its path, a query or hash change on the route included ([§3.4](#_3-4-route-lifecycle)): a guard's dialog that opened before it is closed unanswered, and one that opens after it holds no move, so its answer runs `onYes` or `onNo` and moves nothing. A `navigate-back` a guard emits gives the move up, as No does, whichever way the move led. A held move therefore never blocks the next navigation, whether or not its dialog is ever answered. Unmounting the app closes a held move's dialogs unanswered too.

---

## 3.6 Nested Routes

Using `/*` in a pattern lets you delegate sub-routes to a separate tile.

### 3.6.1 Parent Route

```kumiki fragment
app App
    caps   = [nav.push]
    routes = {
        "/settings/*" -> SettingsLayout,
        "/404"        -> NotFound
    }
```

### 3.6.2 Child Route Map

The child route map is written in the tile definition via `sub-routes`:

```kumiki fragment
tile SettingsLayout
    sub-routes = {
        "/settings/account" -> AccountSettings,
        "/settings/billing" -> BillingSettings,
        "/settings"         -> SettingsHome
    }
    = page(
        heading("Settings"),
        row(
          column(
            link(to="/settings/account") {text: "Account"},
            link(to="/settings/billing") {text: "Billing"}),
          route-outlet()))           # child routes are rendered here
```

`route-outlet()` is a primitive that specifies where children are rendered within the parent route tile.

It need not be written in the parent's own body. A tile the body renders — a layout helper, any number of tiles down — is inlined into the parent's tree, so its outlet is the parent's outlet. That includes a tile that declares `sub-routes` of its own: rendered inside this parent, its outlet shows this parent's child, and its own `sub-routes` apply where it is the route target. A parent with no `route-outlet` anywhere in the tree it renders is [E0113](./errors.md#e0113-sub-routes-without-outlet).

### 3.6.3 Matching Rules

- A parent's `sub-routes` map applies only when [§3.1.2](#_3-1-2-match-order) selects that parent for the path; a more specific sibling (`"/settings/:section"` beside `"/settings/*"`) takes the path and renders its own target, without the parent. When such a sibling takes every path a child matches (`"/settings/account"` there), the child never renders, and `kumiki check` warns at its key ([W0218](./errors.md#w0218-shadowed-sub-route-warning)); a child the sibling takes only some paths of (`"/settings/*"` in the same map, which still matches `/settings/a/b`) still renders at the rest, and so does the parent's default child (`"/settings"` there) at every path of the parent that no other sub-route matches
- Child routes are re-matched within the parent pattern `/settings/*`
- If no child route matches, the parent's `/settings` (default) is used
- If that also fails, fall through to the global `/404`, the one in `app.routes` ([§3.1.3](#_3-1-3-404-is-reserved))
- Multiple `route-outlet()` calls in the tree a single parent tile renders are **undefined** — the runtime renders the matched child into the first outlet it encounters and leaves the rest empty. Design tiles with exactly one outlet.
- The child renders **under** the parent: an `error-boundary` on the parent covers it, and a boundary the child declares itself wins ([Lifecycle §7.3](./lifecycle.md#_7-3-error-boundaries-per-tile)).
- A `ui.<ev>(<Parent>)` subscription is not lifted onto the child: the route picks the child at runtime, and code generation compiles the child as its own route target, so the subscription reaches only what the parent renders itself. Subscribe to the child tile (`ui.click(<Child>)`), which runs wherever the route shows it ([W0212](./errors.md#w0212-ui-event-tile-mismatch-warning)).

---

## 3.7 Query Parameters

Queries are read from `route.query`. For writing, they are not included in `navigate`'s `params` but passed via a separate `query` field.

```kumiki snippet
emit navigate({
    path: "/search",
    params: {},
    query: {"q": searchTerm, "page": "1"}
})
```

The `in` type of the `navigate` effect is an extended version that allows this:

```kumiki fragment
effect navigate cap=nav.push
                in={path: Text, params: Map(Text, Text), query: Map(Text, Text), external: Bool}
                out=Unit
```

`params` and `query` default to `{}` when unspecified, and `external` to `false` (§3.3.2).

---

## 3.8 Prefetch

When you want to fetch data ahead of time once a link enters the viewport:

```kumiki snippet
link(to="/todos/abc-123") {
    text: "Todo abc-123",
    prefetch: loadTodo,           # name of the reducer to emit
    prefetch-args: {"id": "abc-123"}
}
```

`prefetch` is a standard feature that fires on viewport entry via `IntersectionObserver`. The reducer is called with the same argument binding as for `route.enter`. The reducer is named bare, as above, or as a string literal: `prefetch: "loadTodo"` names the same reducer. `prefetch-args` is what the reducer reads as `$route.params`, so it is a `Map(Text, Text)`, and `{"id": 7}` is [E0201](./errors.md#e0201-type-mismatch).

---

## 3.9 Scroll Restoration

Back and Forward return to the scroll position the URL they land on (its path, query and hash) was left at, and any other move into a route scrolls to the top. Enabled by default. An app of one page ([§3.1.3](#_3-1-3-404-is-reserved)) makes no move of its own, so the entries in the history are those of the page it is on, and it leaves the scroll position of each to the browser.

A tile where you want to disable it:

```kumiki snippet
tile Chat
    scroll-restoration = false
    = scroll(...)
```

Scroll to the top on entering a specific route. The argument names a route the app declares — here `"/todos/:id"` from [§3.1](#_3-1-declaring-routes) — and is compared to it as written ([§3.4](#_3-4-route-lifecycle)), so `route.enter("/*")` would not mean "every route":

```kumiki fragment
reducer scrollTop on=route.enter("/todos/:id") do= emit scroll-to({x: 0, y: 0})
```

`scroll-to` is a standard effect.

A navigation whose target has a hash and keeps the path and query already shown — `#faq` on `/docs`, or `/docs#faq` there — is an **in-page jump**, as following a fragment is in a browser. It updates `route.hash`, runs neither `route.leave` nor `route.enter` ([§3.4](#_3-4-route-lifecycle)), and does not scroll to the top. It scrolls the element whose `id` is that hash into view instead. The element is looked up in the root the app is mounted in, the document or the shadow root of a Web Component defined with `shadow: true`, by the hash as written and then percent-decoded. A hash that does not percent-decode, such as `#50% off` (held as `50%%20off`), is looked up as written only. `scroll-restoration = false` does not turn the jump off. When no element has that id, the scroll position is left alone. Following the same hash again jumps again.

Back and Forward between two entries of one page, the same path and query with a different hash, move within the page as a browser moves between a document's fragments. They update `route.hash`, run neither `route.leave` nor `route.enter`, and return to the scroll position that entry was left at, so Back after a jump returns to where the page was before it. An entry with no position kept for it (one the history router reaches after a reload) jumps to its element if it has a hash. On a route with `scroll-restoration = false` they leave the scroll position alone.

Either move renders the page before it scrolls. When that render throws, as when a `tile.mount` or `tile.unmount` reducer it fires throws past its body ([Lifecycle §7.1.6](./lifecycle.md#_7-1-6-tile-mount-tile-unmount)), the page is shown by then, so the move still scrolls as above. What threw is handed on after the scroll, as from a move to another route ([§3.4](#_3-4-route-lifecycle)): as the `err` of the effect that started the move (`navigate`, `navigate-replace`, or `navigate-back` under the memory router), whose `message` names each throw, and otherwise out of the listener that followed the link or answered Back or Forward. The scroll itself throws only where a host has replaced `window.scrollTo` or `scrollIntoView`. The rest of the move still runs then, on these moves as on a move to another route, which still renders, and the scroll's throw is handed on with the others in the order they happened.

A move that another move overtakes before it scrolls does not scroll. A `route.enter` reducer of the move, or a `tile.mount` or `tile.unmount` reducer its render fires, can emit a `navigate` or `navigate-replace`, or `navigate-back` under the memory router, which is made at once and scrolls as its own move does, and the page stays where that later move put it. This holds for a move into a route, an in-page jump and Back or Forward alike, and the overtaken move still hands on what it threw. A navigation a leave guard holds ([§3.5.2](#_3-5-2-leave-guard)) has not moved the app, and neither has a later one back to the location shown that withdraws it, so the move they were made from still scrolls, and where it would have without them: a move into a route to the top, Back or Forward to where its entry was left, and an in-page jump to its element. A held move leaves its page once its Yes is answered, so a later return to that page comes back to where the window was then.

---

## 3.10 Redirects (static)

```kumiki fragment
app App
    routes = {
        "/old-path"  ->> "/new-path",     # ->> is a redirect
        "/new-path"  -> NewPage,
        "/404"       -> NotFound
    }
```

`->>` is a **static redirect**. The moment it matches, it replaces the URL with its target, as a `navigate-replace` to a target on the app's origin does. Unlike a `navigate-replace` with `external: true`, it never leaves for another origin (below). It applies only when it is the entry that owns the path under [§3.1.2](#_3-1-2-match-order): a more specific rendering route declared anywhere in the table wins over it. A target that is not a path resolves against the path it redirects from, as a link's does ([§3.3.1](#_3-3-1-the-link-element-recommended)): `"/docs/old" ->> "moved"` goes to `/docs/moved`.

A target names a path this app serves. One that names an origin of its own does not: a scheme, as in `https://example.com/away`, a `mailto:` or `tel:` URL, or `http:b`, whichever scheme the app is served on, or a host, as in `//cdn.example.com/a`. A redirect replaces the URL inside the app's own history, which only a URL on the app's origin can enter. Check reports such a target at the entry as [E0125](./errors.md#e0125-redirect-unbound-param-redirect-off-origin) (`redirect-off-origin`), whichever origin it names, since the table holds none to compare it with. A target is judged once it resolves against its source, so `"/old" ->> ".//evil.com"` lands on the path `//evil.com` of this app. To send a visitor to another site, render a `link` to it, whose click the browser follows itself ([§3.3.1](#_3-3-1-the-link-element-recommended)).

The target is written in terms of what the source binds:

- A **parameter** of the source is put into the target by name: `"/old/:id" ->> "/items/:id"` sends `/old/42` to `/items/42`, where `route.params.id` is `"42"`. The segment is carried as the URL has it, so `/old/a%20b` lands on `/items/a%20b` and `id` is `"a b"`, as if that URL had been asked for directly.
- A **wildcard** source binds the rest of the path, and a `*` segment in the target puts it back: `"/docs/*" ->> "/help/*"` sends `/docs/a/b` to `/help/a/b`, and `/docs` itself to `/help`. A target with no `*` drops the rest: `"/docs/*" ->> "/help"` sends every path under `/docs` to `/help`.
- A `:name` or `*` in the target that the source does not bind is [E0125](./errors.md#e0125-redirect-unbound-param-redirect-off-origin), reported at the entry. Nothing else in the target is touched.
- The target replaces the whole URL. A query or a hash on the requested URL is not carried over, as a `navigate-replace` to the target would not carry it. A query or a hash written in the target is kept, and a parameter is put into the path before it: `"/old/:id" ->> "/items/:id?ref=old"` sends `/old/42` to `/items/42?ref=old`.

A target that is itself redirected is redirected again, as a `navigate-replace` to it would be: the runtime follows the chain until it reaches a path no redirect owns, and replaces the URL **once**, with the last target, its query and hash included, as the last `navigate-replace` would leave them. Each step looks up the target's path alone, so `"/a" ->> "/b?x=1"` with `"/b" ->> "/c"` lands on `/c`. A chain ends where a target is the path `/404`, whatever entry would match that path, so `"/gone" ->> "/404"` shows the `/404` tile even beside a `"/*" ->> "/"` that matches every other path. With `"/v1" ->> "/v2"` and `"/v2" ->> "/"`, a request for `/v1` lands on `/`, and history holds `/` where `/v1` was asked for, so `navigate-back` returns to the page before it. The same holds for a redirect inside a `sub-routes` map ([§3.6.3](#_3-6-3-matching-rules)), for a chain that passes between the app's `routes` and a `sub-routes` map, for the path the app mounts at, and for server rendering when it is handed the routing module ([Runtime §10.6.1](./runtime.md#_10-6-1-ssr)). Without the routing module, server rendering follows only redirects whose pattern is the path as written.

A chain that never reaches a page — one that comes back to a path it has already visited, or one that keeps reaching new ones (`"/g/*" ->> "/g/x/*"`) — is caught:

- When it is a cycle of redirects each written for a static path and naming a static path, in one route map (the app's `routes`, or one tile's `sub-routes`), check reports it as [E0010](./errors.md#e0010-redirect-cycle): `"/a" ->> "/b"` with `"/b" ->> "/a"`. Paths are compared as the runtime matches them, segment by segment, with a relative target resolved against the path it redirects from.
- Any other is stopped at run time — a loop through a parameter or a wildcard (`"/p/:x" ->> "/q/:x"` with `"/q/:x" ->> "/p/:x"`), one that crosses between route maps, or one that never repeats a path. The runtime gives up when a path comes back, or when a chain would take a 21st redirect, reports it on `console.error` (`[kumiki] redirect loop: /p/1 ->> /q/1 ->> /p/1 — stopped, no redirect applied`, or `[kumiki] more than 20 redirects: …` with the 22 paths), and applies no redirect: the requested path stays in the URL and renders as if no redirect matched it — the `/404` tile, unless a route that renders matches it.

A target can still reach another origin at run time. One led by a parameter or a wildcard takes that part from the visitor's URL, which check does not see: `"/go/:x" ->> ":x"` passes check and sends `/go/mailto:me@example.com` to `mailto:me@example.com`, as `"/go/*" ->> "*"` sends `/go/https:/example.com` to `https:/example.com`. A route table handed to the runtime through its API, without the compiler, can hold one as written. The runtime stops a chain where it reaches one, as it stops a loop: it reports it on `console.error` (`[kumiki] redirect to another origin: /b ->> /away ->> https://example.com/away — stopped, no redirect applied`) and applies no redirect of the chain. This holds under either router, in a `sub-routes` map, and in server rendering with or without the routing module, so the requested path stays in the URL and renders as if no redirect matched it.

---

## 3.11 Example: Routing with Authentication

```kumiki
type SessionId = nominal Text
type Session   = Unknown | SignedOut | SignedIn(SessionId)

slot session  : Session       = Unknown
slot wanted   : Option(Route) = None
slot email    : Text          = ""
slot password : Text volatile = ""

slot signingIn : Bool       = false
slot inbox     : List(Text) = []

effect loadSession cap=storage.read
                   in=Unit
                   out=Result(Option(SessionId), Text)
                   map-request={key: "session", decode: Decoder.Json(SessionId)}

effect saveSession cap=storage.write
                   in=SessionId
                   out=Result(Unit, Text)
                   map-request={key: "session", value: $1}

effect signIn cap=http.post
              in={email: Text, password: Text}
              out=Result(SessionId, HttpError)
              map-request={url: "/api/session", body: Json($1), decode: Decoder.Json(SessionId)}

effect loadInbox cap=http.get
                 in=SessionId
                 out=Result(List(Text), HttpError)
                 map-request={
                     url: "/api/inbox",
                     headers: {"Authorization": "Bearer " + $1.show},
                     decode: Decoder.Json(List(Text))
                 }

reducer start
    on=app.start
    do= emit loadSession()

reducer sessionLoaded
    on=loadSession.ok($stored, _)
    do= session := match $stored with | Some(id) -> SignedIn(id) | None -> SignedOut
        emit navigate-replace({path: route.path, params: {}, query: route.query})

reducer sessionUnread
    on=loadSession.err(_, _)
    do= session := SignedOut
        emit navigate-replace({path: route.path, params: {}, query: route.query})

reducer requireAuth
    on=route.enter("/app/*")
    do= if session == SignedOut
        then { wanted := Some($route)
               emit navigate-replace({path: "/login", params: {}, query: {}}) }

reducer openInbox
    on=route.enter("/app/*")
    do= match session with
            | SignedIn(id) -> emit loadInbox(id)
            | _            -> ()

reducer inboxLoaded
    on=loadInbox.ok($messages, _)
    do= inbox := $messages

reducer inboxUnread
    on=loadInbox.err(_, _)
    do= emit toast({kind: "error", text: "Could not load the inbox"})

reducer doSignIn
    on=ui.submit(SignInForm)
    do= if not signingIn
        then { signingIn := true
               emit signIn({email: email, password: password}) }

reducer signedIn
    on=signIn.ok($id, _)
    do= let back = wanted
        session   := SignedIn($id)
        wanted    := None
        password  := ""
        signingIn := false
        emit saveSession($id)
        match back with
            | Some(to) -> emit navigate-replace({path: to.path, params: {}, query: to.query})
            | None     -> emit navigate-replace({path: "/app/inbox", params: {}, query: {}})

reducer signInFailed
    on=signIn.err(_, _)
    do= signingIn := false
        emit toast({kind: "error", text: "Could not sign in"})

tile SignInForm = form(
    column(
        input(bind=email, type="email", required=true) {id: "email", aria-label: "Email"},
        input(bind=password, type="password", required=true)
          {id: "password", aria-label: "Password"},
        button(text="Sign in", type="submit", loading=signingIn)
    ) {gap: "sm"}
)

tile LoginPage = page(heading("Sign in"), SignInForm)

tile AppShell = page(
    match session with
        | SignedIn(_) -> column(
                             heading("Inbox"),
                             text("at " + route.path + ", tab " + route.query.get-or("tab", "1")),
                             column(for message in inbox text(message)))
        | Unknown     -> text("Loading")
        | SignedOut   -> text(""))

app SignInGuard
    caps   = [storage.read, storage.write, http.get, http.post, nav.replace, notification.show]
    routes = {
        "/"      ->> "/app/inbox",
        "/login" -> LoginPage,
        "/app/*" -> AppShell
    }
    init   = []
```

A reload opens the app on `/app/inbox?tab=2` with nothing known about the session, which is `Unknown` ([§3.5.1](#_3-5-1-enter-guard)). The guard lets that through and the page says it is loading. What storage answers settles it:

- Either answer enters the route again, with its path and its query. That runs every `route.enter` reducer of the route, now that `session` is known.
- With a session in storage, the visitor stays where they are, and `/login` is never shown. `openInbox` loads with the session. It asks for nothing while `session` is `Unknown`: the request would go out without it, and an API that wants one would refuse it.
- Without one, the guard keeps the route and goes to `/login`, and signing in goes back to its path and its query.
- A storage that cannot be read is an `.err`. Without a reducer on it, the session would stay `Unknown` and the page would load forever.
- The session is read from `app.start`, not `app.init`, so that a page a server rendered reads it too ([§3.5.1](#_3-5-1-enter-guard)).
- `signingIn` lets one sign-in through at a time. The answer to a second would find `wanted` cleared by the first, and go to the inbox.

Working example: [71-sign-in-guard](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/71-sign-in-guard.kumiki).

---

## 3.12 Design Decision Record

| Decision | Rationale |
|---|---|
| Made `/404` a built-in page an app may replace | An app cannot ship without a 404, and one that needs nothing special does not have to say so |
| Match order is specificity → definition order | With hash order, behavior would vary under parallel development |
| Made `link` an element | Forcing "a button that emits nav.push" every time wastes tokens |
| Do not write queries in the path | Structurally prevents confusion between path and query |
| Write nested routes in the tile | Aligns route structure with the view hierarchy |
| Made prefetch a link prop | Writing it in a reducer scatters the intent |
| Write guards in reducers | Avoids adding a dedicated DSL (minimizes what must be learned) |

---

## 3.13 Next

- Form submit handlers → [Forms](./forms.md)
- HTTP fetch → [HTTP / Storage](./http.md)
- Error pages / suspense → [Lifecycle](./lifecycle.md)
