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
| `timeout` | `Duration` か `Int`（ミリ秒） | 30 秒 | 応答を待つ時間。過ぎると `status` が 0、`message` が `"timeout"` の `.err` になる |
| `credentials` | `"omit"` `"same-origin"` `"include"` | `"same-origin"` | Cookie を送る相手。意味は fetch の `credentials` と同じ |
| `on-401`、`on-403`、`on-5xx` | `reducer` の名前 | なし | [状態コードごとの処理](#status-handlers) |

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

| フィールド | 受け取る応答 | `reducer` の `on=` |
|---|---|---|
| `on-401` | 401 | `app.http-401` |
| `on-403` | 403 | `app.http-403` |
| `on-5xx` | 500 番台 | `app.http-5xx` |

- その `effect` の `.err` の `reducer` を実行した後に、指定した `reducer` を実行します。
- `app.http-401` などのイベントは、値を持ちません。エラーの内容が必要なときは、その `effect` の `.err` で受け取ります。
- どの `reducer` の名前でもないときは [E0102](../errors/reducers.md#e0102) です。
