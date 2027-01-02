# 3.1 ルート {#routes}

ルートは、URL のパスと、そのパスで表示する `tile` の対応です。[`app`](../language/app.md) の `routes` に書きます。

```kumiki
slot items : Map(Text, Text) = {"1": "牛乳を買う"}

tile Home     = page(heading("ホーム"), link(to="/todos/1", text="最初の予定"))
tile Todo     = page(heading(items.get-or(route.params.get-or("id", ""), "見つかりません")))
tile NotFound = page(heading("ページが見つかりません"))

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

| 書き方 | 意味 |
|---|---|
| `"パターン" -> Tile` | パターンに合うパスで、`Tile` を表示する |
| `"パターン" ->> "行き先"` | パターンに合うパスを、別のパスへ[転送](#redirects)する |

ページの移動でブラウザは HTML を読み直しません。URL だけが変わり、表示する `tile` が切り替わります。サーバーは、どのパスでも同じ HTML を返すように設定します。

## 3.1.1 パターン {#patterns}

パターンは `/` で区切った区間の並びです。

| 区間 | 合うもの | 例 | 合うパス |
|---|---|---|---|
| 固定の文字列 | 同じ文字列の区間 | `/todos` | `/todos` |
| `:名前` | 任意の 1 区間。値は `route.params` に入る | `/todos/:id` | `/todos/42` |
| `*` | 残り全部。区間が無くてもよい | `/docs/*` | `/docs`、`/docs/a`、`/docs/a/b` |

- クエリ（`?` 以降）とハッシュ（`#` 以降）は、対応を決めるときに使いません。値は [`route`](#route) で読みます。
- `:名前` の値は、URL のエンコードを戻した文字列です。`/todos/a%2Fb` の `id` は `"a/b"` です。戻せない区間は、そのままの文字列になります。
- 固定の文字列には、日本語などもそのまま書けます。
- 同じパターンを 2 回書くと [E0008](../errors/program.md#e0008) です。

## 3.1.2 優先順位 {#order}

1 つのパスに複数のパターンが合うときは、左の区間から順に比べ、最初に種類が違う区間で決めます。

1. 固定の文字列
2. `:名前`
3. `*`

すべて同じ種類なら、先に書いたほうを使います。たとえば `/todos/new` には、書く順序に関係なく、`"/todos/:id"` より `"/todos/new"` が優先されます。転送のパターンも同じ順位で比べます。

## 3.1.3 `/404` {#not-found}

`"/404"` に書いた `tile` は、どのパターンにも合わないパスで表示されます。URL は変わらず、`route.path` はリクエストされたパスのままです。

- `"/404"` を省略すると、見出しと、`/` へのリンクだけのページを表示します。リンクは、`/` に合うルートがあるときだけ付きます。
- `"/404"` は転送にできず、`sub-routes` にも書けません（[E0001](../errors/routes.md#e0001)）。合わないパスを別のページへ送るには、`"/*" ->> "/"` を書きます。
- ルートが `"/"` の 1 つだけで、`link` も移動の `effect` も無いアプリは、どのパスでもそのページを表示します。

## 3.1.4 表示する `tile` {#target}

- ルートに書ける `tile` は、`in` を持たないものです（[E0213](../errors/expressions.md#e0213)）。URL の値は、`route` から読みます。
- 本体が `for` や `when` のように、1 つの要素にならない `tile` は、`box` の中に表示されます。

## 3.1.5 `route` {#route}

`route` は、表示中のルートを持つ `slot` です。宣言しなくても使えます。読むだけで、書き込めません。

| フィールド | 型 | 意味 | `/todos/42?tab=a#top` での値 |
|---|---|---|---|
| `path` | `Text` | URL のパス。エンコードされたまま | `"/todos/42"` |
| `pattern` | `Text` | `routes` に書いたパターン | `"/todos/:id"` |
| `params` | `Map(Text, Text)` | `:名前` に合った値 | `{"id": "42"}` |
| `query` | `Map(Text, Text)` | クエリの値。繰り返されたキーは、最後の値 | `{"tab": "a"}` |
| `query-all` | `Map(Text, List(Text))` | クエリの各キーのすべての値。URL に書かれた順 | `{"tab": ["a"]}` |
| `hash` | `Option(Text)` | ハッシュ。`#` は含まない | `Some("top")` |

`/search?tag=a&tag=b` では、`route.query` は `{"tag": "b"}`、`route.query-all` は `{"tag": ["a", "b"]}` です。

- `route` という名前の `slot` は宣言できません（[E0115](../errors/reducers.md#e0115)）。
- プログラムに書く `Route` では、`query-all` を省略できます。省略すると、`query` の各値を持ちます。ほかのフィールドは省略できません（[E0214](../errors/types.md#e0214)）。

## 3.1.6 転送 {#redirects}

`->>` は、パターンに合うパスを開いたときに、行き先へ移動します。元の URL は、ブラウザの履歴に残りません。

```kumiki
tile Items = page(heading("商品 " + route.params.get-or("id", "")))
tile Help  = page(heading("ヘルプ " + route.path))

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

| 行き先の書き方 | 意味 |
|---|---|
| `:名前` | パターンの同じ名前の区間に合った文字列 |
| `*` | パターンの `*` に合った残り全部 |
| `?` や `#` | 行き先に付けるクエリやハッシュ。元の URL のものは引き継がない |
| `/` で始まらない文字列 | 元のパスからの[相対パス](./navigation.md#paths) |

- 行き先が別の転送のパターンに合うときは、続けて転送します。
- パターンに無い `:名前` や `*` を使うと [E0125](../errors/routes.md#e0125) です。
- 行き先は、アプリ内のパスだけです。別のサイトの URL は [E0125](../errors/routes.md#e0125) です。別のサイトへは [`link`](./navigation.md#link) で案内します。
- 固定のパスどうしの転送が元に戻ると [E0010](../errors/routes.md#e0010) です。実行するまでわからない循環、20 回を超える転送、別のサイトへ出る転送は、実行時に取り消し、転送が無いものとしてパスを表示します。理由はコンソールに出ます。
