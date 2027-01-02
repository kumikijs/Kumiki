# 11.9 Routes {#routes}

Errors about [`routes`](../routing/routes.md), [`sub-routes`](../routing/nested.md) and [route events](../routing/events.md).

## E0001 `404-is-redirect` `404-in-sub-routes` `404-spelling` `no-route` {#e0001}

| Kind | Cause |
|---|---|
| `no-route` | `routes` has no entry that shows a `tile` |
| `404-is-redirect` | `/404` is a redirect. It has to show a `tile` |
| `404-in-sub-routes` | `/404` is written in `sub-routes` |
| `404-spelling` | `/404` is written in another way, such as `"/404/"` |

```kumiki invalid E0001
tile Home = page(text("Home"))

app Site
    caps   = []
    routes = {"/" -> Home, "/404" ->> "/"}
    init   = []
```

**Fix**: Write [`"/404" -> NotFound`](../routing/routes.md#not-found) in `routes`.

## E0010 `redirect-cycle` {#e0010}

Redirects lead back to where they start.

```kumiki invalid E0010
tile Home = page(text("Home"))

app Site
    caps   = []
    routes = {"/" -> Home, "/old" ->> "/older", "/older" ->> "/old"}
    init   = []
```

**Fix**: Point one of them to a path that shows a `tile`.

## E0111 `orphan-sub-routes` {#e0111}

A `tile` has `sub-routes`, but no entry of `routes` shows that `tile`.

```kumiki invalid E0111
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(route-outlet())
tile Home     = page(text("Home"))

app Site
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

**Fix**: Add `"/settings/*" -> Settings` to `routes`.

## E0112 `duplicate-sub-route` {#e0112}

A `sub-routes` has the same path twice.

```kumiki invalid E0112
tile Profile  = text("Profile")
tile Security = text("Security")
tile Settings
    sub-routes={"/settings/profile" -> Profile, "/settings/profile" -> Security}
    = page(route-outlet())

app Site
    caps   = []
    routes = {"/settings/*" -> Settings}
    init   = []
```

**Fix**: Remove one, or correct its path.

## E0113 `sub-routes-without-outlet` {#e0113}

A `tile` has `sub-routes` but no [`route-outlet`](../routing/nested.md), in itself or in the tiles it contains.

```kumiki invalid E0113
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(heading("Settings"))

app Site
    caps   = []
    routes = {"/settings/*" -> Settings}
    init   = []
```

**Fix**: Write `route-outlet()` where the `tile` of the sub-route goes.

## E0114 `sub-routes-without-wildcard-parent` {#e0114}

A `tile` has `sub-routes`, and its path in `routes` does not end with `/*`.

```kumiki invalid E0114
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(route-outlet())

app Site
    caps   = []
    routes = {"/settings" -> Settings}
    init   = []
```

**Fix**: Write `"/settings/*" -> Settings`.

## E0119 `route-bind-out-of-scope` {#e0119}

`$route` is read in a `reducer` that is not run by a route. It exists in the reducers of [`route.enter`, `route.leave` and `route.error`](../routing/events.md), and in that of a [`prefetch`](../routing/navigation.md#prefetch).

```kumiki invalid E0119
slot here : Text = ""

tile WhereBtn = button(text="Where am I?")

reducer show on=ui.click(WhereBtn) do= here := $route.path
```

**Fix**: Read [`route`](../routing/routes.md#route), which can be used everywhere: `route.path`.

## E0120 `route-in-app-init` {#e0120}

An argument in [`init`](../language/app.md#init) reads `route`. There is no route yet when it is computed.

```kumiki invalid E0120
effect track cap=http.post in=Text out=Result(Unit, HttpError)
             map-request={url: "/api/visits", body: Json($1), decode: Decoder.None}

tile Home = page(text("Home"))

app Site
    caps   = [http.post]
    routes = {"/" -> Home}
    init   = [track(route.path)]
```

**Fix**: Use a `reducer` on [`route.enter`](../routing/events.md): `do= emit track($route.path)`.

## E0125 `redirect-unbound-param` `redirect-off-origin` {#e0125}

| Kind | Cause |
|---|---|
| `redirect-unbound-param` | The target of a redirect has a `:name` or a `*` that its source does not have |
| `redirect-off-origin` | The target is a URL of another site |

```kumiki invalid E0125
tile Item = page(text("Item"))

app Shop
    caps   = []
    routes = {"/items/:id" -> Item, "/products/:sku" ->> "/items/:id"}
    init   = []
```

**Fix**: Use the same name on both sides: `"/products/:id" ->> "/items/:id"`. To lead to another site, show a [`link`](../routing/navigation.md#link).

## E0228 `undef-route-pattern` {#e0228}

A [route event](../routing/events.md) names a path that is not written in `routes` or `sub-routes` in the same way, or that is a redirect.

```kumiki invalid E0228
slot opened : Int = 0

reducer open on=route.enter("/items/:sku") do= opened := opened + 1

tile Item = page(text(opened.show))

app Shop
    caps   = []
    routes = {"/items/:id" -> Item}
    init   = []
```

**Fix**: Write the path as it stands in `routes`: `/items/:id`.

## W0218 `shadowed-sub-route` {#w0218}

A sub-route is never shown, because an entry of `routes` takes all of its paths.

```kumiki invalid W0218
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(route-outlet())
tile Account  = page(text("Account"))

app Site
    caps   = []
    routes = {"/settings/*" -> Settings, "/settings/profile" -> Account}
    init   = []
```

**Fix**: Remove one of the two. [Order of matching](../routing/routes.md#order) tells which entry takes a path.

## W0223 `unfilled-path-param` {#w0223}

A path or a URL has a `{name}` that its `params` does not fill. The braces stay in the address.

```kumiki invalid W0223
tile ItemLink = link("Item 1", to="/items/{id}", params={"item": "1"})
```

**Fix**: Write the name in [`params`](../routing/navigation.md#paths): `params={"id": "1"}`.

## W0233 `unmatched-path` {#w0233}

No route matches the target of a [`link`](../routing/navigation.md), a `navigate` or a redirect, so [`/404`](../routing/routes.md#not-found) shows there.

```kumiki invalid W0233
tile Home = page(link("Post", to="/psots/1"))
tile Post = page(text("post"))

app Blog caps=[] routes={"/" -> Home, "/posts/:id" -> Post} init=[]
```

A target that is computed is checked as far as it is written. `"/psots/" + id` is reported, `base + id` is not.

**Fix**: Correct the path, or add the route. Write `external=true` for a path that the server answers, such as `/manual.pdf`.
