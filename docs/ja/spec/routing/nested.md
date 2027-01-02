# 3.4 入れ子のルート {#nested-routes}

入れ子のルートは、ページの外枠を残したまま、一部だけをパスに応じて切り替えるルートです。

```kumiki
tile Settings
    sub-routes = {
        "/settings"         -> General,
        "/settings/account" -> Account,
        "/settings/old"     ->> "/settings/account"
    }
    = page(
        heading("設定"),
        row(
            link(to="/settings", text="全般"),
            link(to="/settings/account", text="アカウント")),
        route-outlet())

tile General = text("全般の設定")
tile Account = text("アカウントの設定")

app SettingsApp
    caps   = []
    routes = {"/" ->> "/settings", "/settings/*" -> Settings}
    init   = []
```

| 書くもの | 場所 | 意味 |
|---|---|---|
| `"/…/*" -> Tile` | `app` の `routes` | 親のルート。パターンは `/*` で終わる（[E0114](../errors/routes.md#e0114)） |
| `sub-routes = {…}` | 親の `tile` | 子のルートの一覧。書き方は [`routes`](./routes.md) と同じで、パスは `/` から全部書く |
| `route-outlet()` | 親の本体 | 子の `tile` を表示する場所 |

`/settings/account` を開くと、`Settings` の見出しとリンクが表示され、`route-outlet()` の位置に `Account` が表示されます。

## 3.4.1 子の選び方 {#matching}

1. `app` の `routes` から、[優先順位](./routes.md#order)に従って親を選びます。
2. 親の `sub-routes` から、同じ優先順位で子を選びます。
3. 合う子が無いときは、`/*` を除いた親のパス（上の例では `"/settings"`）の子を表示します。
4. それも無いときは、[`/404`](./routes.md#not-found) を表示します。

`route.pattern` は、子を表示しているときも親のパターンです。

## 3.4.2 規則 {#rules}

- `route-outlet()` は、親が呼び出す別の `tile` の中にあってもかまいません。どこにも無いと [E0113](../errors/routes.md#e0113) です。
- `if session.is-some then route-outlet() else Login` のように、分岐の中に書いてもかまいません。その分岐を表示していない間は、子も表示せず、子の本体は実行しません。
- `route-outlet()` は 1 つだけ書きます。複数あるときは、最初の 1 つに表示します。
- `sub-routes` を持つ `tile` が、どのルートの行き先でもないと [E0111](../errors/routes.md#e0111) です。
- 子の `tile` も、[ルートに書ける `tile`](./routes.md#target) の条件に従います。
- 別のルートが優先されて表示されることのない子には、[W0218](../errors/routes.md#w0218) が出ます。
- 親の `tile` を対象にした `ui.click` などは、子の中の要素では起きません。子の `tile` を対象にします。
- 親の [`error-boundary`](../lifecycle/errors.md#error-boundary) は、子で起きたパニックも受け取ります。子が `error-boundary` を持つときは、子が受け取ります。
