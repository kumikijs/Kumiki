# 6.3 HTTP の設定 {#configuration}

`app` の `http` は、すべての [HTTP リクエスト](./requests.md)に共通の設定です。

```kumiki
type Session = {token: Text}

slot session : Option(Session) volatile = None
slot todos   : List(Text) = []

fn auth(session: Option(Session)) -> Map(Text, Text)
    = match session with
        | Some(s) -> {"Authorization": "Bearer " + s.token}
        | None    -> {}

effect load-todos
    cap         = http.get
    in          = Unit
    out         = Result(List(Text), HttpError)
    map-request = {url: "/todos", decode: Decoder.Json(List(Text))}

reducer loaded     on=load-todos.ok($todos, _) do= todos := $todos
reducer not-loaded on=load-todos.err(_, _)     do= todos := []

reducer signed-out
    on=app.http-401
    do= session := None
        emit navigate({path: "/login"})

tile Home  = page(for todo in todos text(todo))
tile Login = page(heading("ログイン"))

app Todos
    caps   = [http.get, nav.push]
    routes = {"/" -> Home, "/login" -> Login}
    init   = [load-todos()]
    http   = {
        base-url: "https://api.example.com/v1",
        headers: auth(session),
        timeout: Duration.s(10),
        on-401: signed-out
    }
```

| フィールド | 型 | 省略したとき | 意味 |
|---|---|---|---|
| `base-url` | `Text` | ページと同じサーバー | [リクエストの `url` の前に付ける URL](#base-url) |
| `headers` | `Map(Text, Text)` | なし | [すべてのリクエストに付けるヘッダー](#headers) |
| `timeout` | `Duration` か `Int`（ミリ秒） | 30 秒 | 応答を待つ時間。過ぎると `status` が 0、`message` が `"timeout"` の `.err` になる。[`Stream`](./streams.md#response) では、応答が始まるまでの時間 |
| `credentials` | `"omit"` `"same-origin"` `"include"` | `"same-origin"` | Cookie を送る相手。意味は fetch の `credentials` と同じ |
| `on-401`、`on-403`、`on-5xx` | `reducer` か `effect` の名前 | なし | [状態コードごとの処理](#status-handlers) |

`base-url`、`headers`、`timeout`、`credentials` には式を書けます。リクエストを送るたびに計算するので、`slot` の値が変わると、次のリクエストから変わります。

::: tip
ログインの状態は、トークンを `slot` や `localStorage` に置くより、サーバーが設定する HttpOnly の Cookie で扱うほうが安全です。別のサーバーの API に Cookie を送るには、`credentials: "include"` と書きます。
:::

## 6.3.1 `base-url` {#base-url}

リクエストの `url` は、`base-url` と次のようにつなぎます。

| `url` | 送り先（`base-url` が `https://api.example.com/v1` のとき） |
|---|---|
| `"/todos"`、`"todos"` | `https://api.example.com/v1/todos` |
| `"?page=2"` | `https://api.example.com/v1?page=2` |
| `"https://other.example.com/a"` | `https://other.example.com/a` |

`base-url` に `?` か `#` があるときは、`url` をそのまま後ろにつなぎます。

## 6.3.2 `headers` {#headers}

`headers` は、`base-url` と同じオリジン（スキーム、ホスト、ポート）へのリクエストにだけ付きます。`base-url` が無いときは、ページと同じオリジンへのリクエストに付きます。ほかのサーバーに、認証のヘッダーが送られることはありません。

同じヘッダーがリクエストの [`headers`](./requests.md#request) にもあるときは、リクエストのものを使います。

## 6.3.3 状態コードごとの処理 {#status-handlers}

| フィールド | 受け取る応答 | 書く名前 |
|---|---|---|
| `on-401` | 401 | `reducer` か、[ログインを更新する](#renew) `effect` |
| `on-403` | 403 | `on-401` と同じ |
| `on-5xx` | 500 番台 | `reducer` |

`reducer` の `on=` には、`app.http-401`、`app.http-403`、`app.http-5xx` のイベントを書きます。かっこの中で、エラーの [`HttpError`](./requests.md#http-error) と、失敗した `effect` の名前の `Text` を受け取れます。

```kumiki fragment
slot notice : Text = ""

reducer trouble
    on=app.http-5xx($error, $effect)
    do= notice := $effect + " の失敗: " + $error.message
```

- その `effect` の `.err` の `reducer` を実行した後に、指定した `reducer` を実行します。
- その `effect` に渡した値は受け取れません。必要なときは、その `effect` の `.err` で受け取ります。
- どの `reducer` の名前でもないときは [E0102](../errors/reducers.md#e0102) です。

## 6.3.4 ログインの更新 {#renew}

`on-401` と `on-403` には、新しいトークンを取得するなどしてログインを更新する `effect` の名前も書けます。その状態コードで失敗したリクエストは、`effect` が終わるのを待ってから、もう一度送られます。

```kumiki
slot token   : Option(Text) volatile = None
slot orders  : List(Text) = []
slot message : Text = ""

fn auth(token: Option(Text)) -> Map(Text, Text)
    = match token with
        | Some(t) -> {"Authorization": "Bearer " + t}
        | None    -> {}

effect load-orders
    cap         = http.get
    in          = Unit
    out         = Result(List(Text), HttpError)
    map-request = {url: "/orders", decode: Decoder.Json(List(Text))}

effect refresh
    cap         = http.post
    in          = Unit
    out         = Result(Text, HttpError)
    map-request = {url: "/session", decode: Decoder.Text}

reducer loaded     on=load-orders.ok($orders, _) do= orders := $orders
reducer not-loaded on=load-orders.err($e, _)     do= message := $e.message
reducer refreshed  on=refresh.ok($token, _)      do= token := Some($token)
reducer signed-out on=refresh.err(_, _)          do= token := None
                                                     emit navigate({path: "/login"})

tile Home  = page(for order in orders text(order), text(message))
tile Login = page(heading("ログイン"))

app Shop
    caps   = [http.get, http.post, nav.push]
    routes = {"/" -> Home, "/login" -> Login}
    init   = [load-orders()]
    http   = {base-url: "/api", headers: auth(token), on-401: refresh}
```

| `effect` の結果 | 待っていたリクエスト |
|---|---|
| `.ok` | `effect` の `reducer` を実行した後に、もう一度送る。`headers` と `map-request` は計算し直す |
| `.err` | 最初に失敗したときのエラーで、`.err` が起きる |

- もう一度送るリクエストの最初の失敗は、どの `reducer` にも届きません。
- `effect` の `in` は `Unit` にします（[E0201](../errors/types.md#e0201)）。`policy` に関係なく、すぐに実行します。
- `effect` の実行中に同じ状態コードで失敗したリクエストは、同じ実行の結果を待ちます。実行が終わる前に送り、終わった後に失敗したリクエストも、新しく実行せずに、もう一度送るか `.err` になります。
- もう一度送るのは 1 回だけです。また同じ状態コードで失敗すると、`.err` が起きます。
- `on-401` や `on-403` に書いた `effect` が失敗したときは、これらの状態コードでも、その `effect` の `.err` が起きます。
- 待っているリクエストは[取り消せます](../language/effects.md#cancel)。[`policy`](../language/effects.md#policy) も働きます。
- [サーバーサイドレンダリング](../runtime/ssr.md#server)では、サーバーではなくブラウザがもう一度送ります。
