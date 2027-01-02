# 11.9 ルート {#routes}

[`routes`](../routing/routes.md)、[`sub-routes`](../routing/nested.md)、[ルートのイベント](../routing/events.md)に関するエラーです。

## E0001 `404-is-redirect` `404-in-sub-routes` `404-spelling` `no-route` {#e0001}

| 種類 | 原因 |
|---|---|
| `no-route` | `routes` に、`tile` を表示する項目が無い |
| `404-is-redirect` | `/404` がリダイレクトになっている。`/404` は `tile` を表示する必要がある |
| `404-in-sub-routes` | `/404` が `sub-routes` に書かれている |
| `404-spelling` | `/404` が、`"/404/"` のような別の形で書かれている |

```kumiki invalid E0001
tile Home = page(text("Home"))

app Site
    caps   = []
    routes = {"/" -> Home, "/404" ->> "/"}
    init   = []
```

**直し方**: `routes` に [`"/404" -> NotFound`](../routing/routes.md#not-found) と書きます。

## E0010 `redirect-cycle` {#e0010}

リダイレクトが、たどると元のパスに戻ります。

```kumiki invalid E0010
tile Home = page(text("Home"))

app Site
    caps   = []
    routes = {"/" -> Home, "/old" ->> "/older", "/older" ->> "/old"}
    init   = []
```

**直し方**: どれかを、`tile` を表示するパスに向けます。

## E0111 `orphan-sub-routes` {#e0111}

`tile` に `sub-routes` がありますが、`routes` のどの項目もその `tile` を表示しません。

```kumiki invalid E0111
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(route-outlet())
tile Home     = page(text("Home"))

app Site
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

**直し方**: `routes` に `"/settings/*" -> Settings` を追加します。

## E0112 `duplicate-sub-route` {#e0112}

1 つの `sub-routes` に、同じパスが 2 回書かれています。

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

**直し方**: 片方を削除するか、パスを直します。

## E0113 `sub-routes-without-outlet` {#e0113}

`tile` に `sub-routes` がありますが、その `tile` にも、中に含む `tile` にも [`route-outlet`](../routing/nested.md) がありません。

```kumiki invalid E0113
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(heading("Settings"))

app Site
    caps   = []
    routes = {"/settings/*" -> Settings}
    init   = []
```

**直し方**: サブルートの `tile` を表示する場所に `route-outlet()` を書きます。

## E0114 `sub-routes-without-wildcard-parent` {#e0114}

`sub-routes` のある `tile` のパスが、`routes` で `/*` で終わっていません。

```kumiki invalid E0114
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(route-outlet())

app Site
    caps   = []
    routes = {"/settings" -> Settings}
    init   = []
```

**直し方**: `"/settings/*" -> Settings` と書きます。

## E0119 `route-bind-out-of-scope` {#e0119}

ルートから実行されるとは限らない `reducer` で、`$route` を読んでいます。使えるのは、[`route.enter`、`route.leave`、`route.error`](../routing/events.md) の `reducer` と、[`prefetch`](../routing/navigation.md#prefetch) の `reducer` です。

```kumiki invalid E0119
slot here : Text = ""

tile WhereBtn = button(text="Where am I?")

reducer show on=ui.click(WhereBtn) do= here := $route.path
```

**直し方**: どこでも使える [`route`](../routing/routes.md#route) を、`route.path` のように読みます。

## E0120 `route-in-app-init` {#e0120}

[`init`](../language/app.md#init) の引数が `route` を読んでいます。引数を計算する時点では、まだルートがありません。

```kumiki invalid E0120
effect track cap=http.post in=Text out=Result(Unit, HttpError)
             map-request={url: "/api/visits", body: Json($1), decode: Decoder.None}

tile Home = page(text("Home"))

app Site
    caps   = [http.post]
    routes = {"/" -> Home}
    init   = [track(route.path)]
```

**直し方**: [`route.enter`](../routing/events.md) の `reducer` を使います。この例では `do= emit track($route.path)` と書きます。

## E0125 `redirect-unbound-param` `redirect-off-origin` {#e0125}

| 種類 | 原因 |
|---|---|
| `redirect-unbound-param` | リダイレクト先に、元のパスに無い `:名前` や `*` がある |
| `redirect-off-origin` | リダイレクト先が、ほかのサイトの URL である |

```kumiki invalid E0125
tile Item = page(text("Item"))

app Shop
    caps   = []
    routes = {"/items/:id" -> Item, "/products/:sku" ->> "/items/:id"}
    init   = []
```

**直し方**: `"/products/:id" ->> "/items/:id"` のように、両側で同じ名前を使います。ほかのサイトへは [`link`](../routing/navigation.md#link) で案内します。

## E0228 `undef-route-pattern` {#e0228}

[ルートのイベント](../routing/events.md)に書いたパスが、`routes` や `sub-routes` に同じ形で書かれていません。または、リダイレクトです。

```kumiki invalid E0228
slot opened : Int = 0

reducer open on=route.enter("/items/:sku") do= opened := opened + 1

tile Item = page(text(opened.show))

app Shop
    caps   = []
    routes = {"/items/:id" -> Item}
    init   = []
```

**直し方**: `/items/:id` のように、`routes` にあるとおりにパスを書きます。

## W0218 `shadowed-sub-route` {#w0218}

サブルートのすべてのパスを `routes` の項目が受け取るので、サブルートは決して表示されません。

```kumiki invalid W0218
tile Profile  = text("Profile")
tile Settings sub-routes={"/settings/profile" -> Profile} = page(route-outlet())
tile Account  = page(text("Account"))

app Site
    caps   = []
    routes = {"/settings/*" -> Settings, "/settings/profile" -> Account}
    init   = []
```

**直し方**: どちらかを削除します。どの項目がパスを受け取るかは、[照合の順序](../routing/routes.md#order)で決まります。

## W0223 `unfilled-path-param` {#w0223}

パスや URL に、`params` で埋められない `{名前}` があります。波括弧がアドレスにそのまま残ります。

```kumiki invalid W0223
tile ItemLink = link("Item 1", to="/items/{id}", params={"item": "1"})
```

**直し方**: `params={"id": "1"}` のように、[`params`](../routing/navigation.md#paths) に同じ名前を書きます。

## W0233 `unmatched-path` {#w0233}

[`link`](../routing/navigation.md)、`navigate`、転送の行き先に合うルートがありません。移動すると [`/404`](../routing/routes.md#not-found) が表示されます。

```kumiki invalid W0233
tile Home = page(link("記事", to="/psots/1"))
tile Post = page(text("記事"))

app Blog caps=[] routes={"/" -> Home, "/posts/:id" -> Post} init=[]
```

計算する行き先は、書いてある部分だけを調べます。`"/psots/" + id` は報告され、`base + id` は報告されません。

**直し方**: パスを直すか、ルートを追加します。`/manual.pdf` のようにサーバーが応答するパスには、`external=true` を書きます。
