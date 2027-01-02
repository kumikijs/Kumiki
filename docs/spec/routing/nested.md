# 3.4 Nested Routes {#nested-routes}

Nested routes keep the frame of a page and change only a part of it by the path.

```kumiki
tile Settings
    sub-routes = {
        "/settings"         -> General,
        "/settings/account" -> Account,
        "/settings/old"     ->> "/settings/account"
    }
    = page(
        heading("Settings"),
        row(
            link(to="/settings", text="General"),
            link(to="/settings/account", text="Account")),
        route-outlet())

tile General = text("General settings")
tile Account = text("Account settings")

app SettingsApp
    caps   = []
    routes = {"/" ->> "/settings", "/settings/*" -> Settings}
    init   = []
```

| What to write | Where | Meaning |
|---|---|---|
| `"/…/*" -> Tile` | `routes` of the `app` | The parent route. Its pattern ends with `/*` ([E0114](../errors/routes.md#e0114)) |
| `sub-routes = {…}` | the parent `tile` | The child routes, written as [`routes`](./routes.md) are, each path in full from `/` |
| `route-outlet()` | the body of the parent | Where the child `tile` shows |

At `/settings/account`, the heading and the links of `Settings` show, with `Account` in the place of `route-outlet()`.

## 3.4.1 Which Child Shows {#matching}

1. The parent is chosen from `routes` of the `app` by [precedence](./routes.md#order).
2. The child is chosen from `sub-routes` of the parent by the same precedence.
3. When no child matches, the child at the path of the parent without `/*` shows (`"/settings"` above).
4. When there is none either, [`/404`](./routes.md#not-found) shows.

`route.pattern` is the pattern of the parent, also while a child shows.

## 3.4.2 Rules {#rules}

- `route-outlet()` may be in another `tile` that the parent calls. Having none anywhere is [E0113](../errors/routes.md#e0113).
- `route-outlet()` may be in a branch, as in `if session.is-some then route-outlet() else Login`. While the branch does not show, neither does the child, whose body does not run.
- Write one `route-outlet()`. When there are several, the child shows in the first.
- A `tile` with `sub-routes` that no route leads to is [E0111](../errors/routes.md#e0111).
- A child `tile` meets the conditions for the [`tile` of a route](./routes.md#target).
- A child that never shows because another route takes its paths gets [W0218](../errors/routes.md#w0218).
- An event such as `ui.click` on the parent `tile` does not happen for the elements of the child. Name the child `tile` instead.
- The [`error-boundary`](../lifecycle/errors.md#error-boundary) of the parent also covers panics in the child. One on the child comes first.
