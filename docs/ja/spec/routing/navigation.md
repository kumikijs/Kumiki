# 3.2 ページの移動 {#navigation}

ページを移動する方法は 2 つあります。ユーザーがクリックして移動するときは [`link`](#link)、`reducer` から移動するときは標準の `effect` の [`navigate`](#navigate) を使います。

## 3.2.1 `link` {#link}

`link` は、クリックすると移動する要素です。

```kumiki fragment
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = [{id: 1, title: "牛乳を買う"}]

tile TodoLinks = column(
    for todo in todos
        link(to="/todos/{id}", params={"id": todo.id.show}, text=todo.title),
    link(to="/search", query={"q": "牛乳"}, text="牛乳を検索"),
    link(to="https://example.com", external=true, text="別のサイト"))
```

| prop | 型 | 意味 |
|---|---|---|
| `to` | `Text` | [行き先](#paths) |
| `params` | `Map(Text, Text)` | `to` の `{名前}` に入れる値 |
| `query` | `Map(Text, Text)` | 行き先に付けるクエリ。1 つのキーに[複数の値](../http/requests.md#repeated)も書ける |
| `external` | `Bool` | `true` にすると、新しいタブで開く |
| `text` | `Text` | 表示する文字。子要素でもよい |
| `prefetch`、`prefetch-args` | — | [先読み](#prefetch) |

アプリ内のパスへの `link` は、HTML を読み直さずに移動します。`caps` への追加は要りません。別のサイトの URL や `mailto:` などへの `link` は、HTML の `<a>` と同じくブラウザが開きます。

## 3.2.2 `navigate` {#navigate}

`reducer` から移動するには、次の[標準の `effect`](../stdlib/effects.md) を発行します。

| effect | ケイパビリティ | 動作 |
|---|---|---|
| `navigate` | `nav.push` | 移動し、履歴に新しい項目を加える |
| `navigate-replace` | `nav.replace` | 移動し、履歴の今の項目を置き換える |
| `navigate-back` | `nav.back` | 履歴を 1 つ戻る。引数は無い |

```kumiki
slot term : Text = ""

tile SearchForm = form(input(bind=term, aria-label="検索語"), button(text="検索", type="submit"))

reducer search
    on=ui.submit(SearchForm)
    do= emit navigate({path: "/search", query: {"q": term}})

tile Home    = page(SearchForm)
tile Results = page(heading("「" + route.query.get-or("q", "") + "」の検索結果"))

app Search
    caps   = [nav.push]
    routes = {"/" -> Home, "/search" -> Results}
    init   = []
```

`navigate` と `navigate-replace` の引数は、次のフィールドを持つレコードです。

| フィールド | 型 | 必須 | 意味 |
|---|---|---|---|
| `path` | `Text` | 必須 | [行き先](#paths) |
| `params` | `Map(Text, Text)` | 任意 | `path` の `{名前}` に入れる値 |
| `query` | `Map(Text, Text)` | 任意 | 行き先に付けるクエリ。1 つのキーに[複数の値](../http/requests.md#repeated)も書ける |
| `external` | `Bool` | 任意 | `true` にすると、別のサイトへも移動できる |

今のページのクエリを引き継ぐには、`query: route.query-all` と書きます。

結果を受け取る `reducer` は、行き先のクエリを [`route`](./routes.md#route) と同じ形で読みます。`on=navigate.err(_, $target)` では、`$target.query` がキーごとに 1 つの `Text`、`$target.query-all` がすべての値です。

別のサイトへの移動は、`external: true` のときだけ行います。指定が無いときは移動せず、`.err` になります。

::: warning
ユーザーが送った値を `path` に使い、`external: true` を付けると、任意のサイトへ移動させられるアプリになります。`external: true` は、行き先がプログラムに書いてあるときだけ使ってください。
:::

## 3.2.3 行き先の書き方 {#paths}

`link` の `to` と `navigate` の `path` は、同じ規則で読みます。

| 書き方 | 例 | 意味 |
|---|---|---|
| `/` で始まる | `"/todos"` | アプリ内のパス。合うルートが無いと [W0233](../errors/routes.md#w0233) が出る |
| `/` でも URL でもない | `"edit"`、`"../list"` | 今のパスからの相対パス。`/docs/intro` で `"edit"` は `/docs/edit` |
| `?` で始まる | `"?page=2"` | 今のパスで、クエリだけを変える |
| `#` で始まる | `"#faq"` | 同じページの、`id` が `faq` の要素 |
| `https:` `http:` の URL | `"https://example.com"` | 別のサイト |
| `mailto:` `tel:` `sms:` | `"mailto:a@example.com"` | メールや電話のアプリ |

- ほかの種類の URL（`javascript:` など）へは移動しません。`link` は `href` の無い要素になり、`navigate` は `.err` になります。
- `{名前}` は、`params` の同じ名前の値に置き換わります。値は URL 用にエンコードされるので、`/` や `?` を含んでいても 1 つの区間に収まります。
- `{名前}` に対応する値が `params` に無いと、置き換えずに残ります。両方がリテラルのときは [W0223](../errors/routes.md#w0223) が出ます。
- 値が `.` か `..` の区間になるときは移動しません。

## 3.2.4 スクロール位置 {#scroll}

| 移動 | スクロール位置 |
|---|---|
| 別のページへ移動する | 一番上 |
| ブラウザの「戻る」「進む」で移動する | そのページを離れたときの位置 |
| 同じページのハッシュ（`#faq`）へ移動する | `id` が同じ要素が見える位置。要素が無ければ変わらない |

ページの `tile` に `scroll-restoration = false` を書くと、そのページへの移動ではスクロール位置を変えません。ハッシュへの移動は変わりません。

```kumiki fragment
tile Chat
    scroll-restoration = false
    = page(scroll(text("メッセージ")))
```

次の Tab と画面の読み上げも、移動した先から続きます（[アクセシビリティ](../lifecycle/accessibility.md#automatic)）。

任意の位置へ動かすには、標準の `effect` の [`scroll-to`](../stdlib/effects.md#scroll-to) を使います。

## 3.2.5 先読み {#prefetch}

`link` に `prefetch` を書くと、その `link` が画面に入ったときに、指定した `reducer` を実行します。移動先のデータを、クリックの前に読み込むために使います。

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
reducer failed on=load-todo.err(_, _)    do= todo := "読み込めませんでした"

tile Home   = page(link(to="/todos/7", text="予定 7", prefetch=open, prefetch-args={"id": "7"}))
tile Detail = page(text(todo))

app Prefetch
    caps   = [http.get]
    routes = {"/" -> Home, "/todos/:id" -> Detail}
    init   = []
```

| prop | 型 | 意味 |
|---|---|---|
| `prefetch` | `reducer` の名前 | 画面に入ったときに実行する `reducer` |
| `prefetch-args` | `Map(Text, Text)` | `reducer` が `$route.params` として読む値 |
