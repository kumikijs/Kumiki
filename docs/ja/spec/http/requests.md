# 6.1 HTTP リクエスト {#http}

HTTP リクエストは、次のケイパビリティを持つ [`effect`](../language/effects.md) で送ります。HTTP のメソッドはケイパビリティで決まります。

| ケイパビリティ | メソッド |
|---|---|
| `http.get` | GET |
| `http.post` | POST |
| `http.put` | PUT |
| `http.patch` | PATCH |
| `http.delete` | DELETE |

```kumiki
type Todo = {id: Int, title: Text, done: Bool}

slot todos : List(Todo) = []
slot title : Text       = ""
slot error : Text       = ""

effect load-todos
    cap         = http.get
    in          = {done: Bool}
    out         = Result(List(Todo), HttpError)
    map-request = {url: "/api/todos", query: {"done": $1.done.show}, decode: Decoder.Json(List(Todo))}

effect add-todo
    cap         = http.post
    in          = {title: Text}
    out         = Result(Todo, HttpError)
    map-request = {url: "/api/todos", body: Json($1), decode: Decoder.Json(Todo)}

reducer loaded     on=load-todos.ok($todos, _) do= todos := $todos
reducer not-loaded on=load-todos.err($e, _)    do= error := $e.message
reducer added      on=add-todo.ok($todo, _)    do= todos := todos.push($todo)
reducer not-added  on=add-todo.err($e, _)      do= error := $e.message

tile AddForm = form(input(bind=title, required=true, aria-label="予定"), button(text="追加する"))

reducer add
    on=ui.submit(AddForm)
    do= emit add-todo({title: title})

tile Home = page(AddForm, for todo in todos text(todo.title), text(error))

app Todos
    caps   = [http.get, http.post]
    routes = {"/" -> Home}
    init   = [load-todos({done: false})]
```

## 6.1.1 リクエストのフィールド {#request}

[`map-request`](../language/effects.md#map-request) は、次のフィールドを持つレコードを作ります。

| フィールド | 型 | 必須 | 意味 |
|---|---|---|---|
| `url` | `Text` | 必須。[`base-url`](./configuration.md#base-url) があるときは省略できる | リクエストを送る URL |
| `params` | `Map(Text, Text)` | 任意 | `url` の `{名前}` に入れる値 |
| `query` | `Map(Text, Text)` | 任意 | URL に付けるクエリ。1 つのキーに[複数の値](#repeated)も書ける |
| `headers` | `Map(Text, Text)` | 任意 | リクエストのヘッダー |
| `body` | 何でもよい | 任意。`http.get` には書けない | [送る内容](#body) |
| `decode` | `Decoder` | 任意 | [応答の読み方](#decode) |

- `params` と `query` の値は、URL 用にエンコードされます。`params` の値は、`/` や `?` を含んでいても 1 つの区間に収まります。
- `{名前}` に対応する値が `params` に無いと、置き換えずに送ります。リテラルで書いたときは [W0223](../errors/routes.md#w0223) が出ます。
- `..` で始まりより上に出る URL と、`params` の値が `.` か `..` になる URL は送りません。`status` が 0 の `.err` になります。
- 名前は引用符で囲みます。`headers: {Content-Type: "text/csv"}` はレコードになるので、[E0201](../errors/types.md#e0201) です。
- 制限時間や Cookie の送り方は、[アプリ全体の設定](./configuration.md)で決めます。

## 6.1.2 送る内容 {#body}

`body` には、`HttpBody(T)` の値を書きます。

| 値 | 送る内容 | `Content-Type` |
|---|---|---|
| `Json(値)` | 値の [JSON](./json.md) | `application/json` |
| `Form(Map(Text, Text))` | `a=1&b=2` の形 | `application/x-www-form-urlencoded` |
| `Multipart(Map(Text, FormValue))` | 文字列とファイルの組 | `multipart/form-data` |
| `Text(文字列)` | 文字列のまま | なし |
| `Bytes(バイト列)` | バイト列のまま | なし |
| `Empty` | 何も送らない | なし |

- [`FormValue`](../stdlib/types.md#domain) は、文字列の `TextV(Text)` か、ファイルの `FileV(File)` です。
- `Form` と `Multipart` の 1 つのキーに、[複数の値](#repeated)を書けます。
- ほかの値を書くと、`Json` と同じように送ります。

## 6.1.3 応答の読み方 {#decode}

`decode` は、応答の本文を何として読むかを決めます。`.ok` の `reducer` には、読んだ値が届きます。

| `decode` | 読んだ値の型 |
|---|---|
| `Decoder.Json(T)` | `T`。[JSON](./json.md) を `T` として読む |
| `Decoder.Text` | `Text` |
| `Decoder.Bytes` | `Bytes` |
| `Decoder.None` | `Unit`。本文を読まない |
| `Decoder.Response(…)` | [`HttpResponse(T)`](#response)。本文、状態コード、ヘッダー |
| `Decoder.Event(…)` | `ServerEvent(T)`。[届いた分から受け取る応答](./streams.md#server-event)のイベント |

- 読んだ値の型は、`out` の `Result(T, HttpError)` の `T` と同じでなければなりません（[E0310](../errors/effects.md#e0310)）。
- `decode` を省略すると、JSON として読み、型を確かめずに渡します（[W0236](../errors/effects.md#w0236)）。
- 本文の無い応答（204 など）には、`Decoder.None` を使います。
- 応答の残りを待たずに、届いた分から表示するには、`out=Stream(T, HttpError)` と書きます（[応答を届いた分から受け取る](./streams.md#response)）。`Decoder.Event` は、そのときだけ使えます（[E0201](../errors/types.md#e0201)）。

### 状態コードとヘッダー {#response}

`Decoder.Response(…)` は、応答の状態コードとヘッダーを、本文と一緒に渡します。本文は、括弧の中の `Decoder` で読みます。

```kumiki fragment
type Post = {id: Int, title: Text}

slot posts : List(Post) = []
slot total : Option(Text) = None

effect load-posts
    cap         = http.get
    in          = Unit
    out         = Result(HttpResponse(List(Post)), HttpError)
    map-request = {url: "/api/posts", decode: Decoder.Response(Decoder.Json(List(Post)))}

reducer loaded
    on=load-posts.ok($response, _)
    do= posts := $response.body
        total := $response.headers.get("x-total-count")
```

`HttpResponse(T)` は、次のフィールドを持つレコードです。

| フィールド | 型 | 意味 |
|---|---|---|
| `status` | `HttpStatus` | 応答の状態コード |
| `headers` | `Map(Text, Text)` | 応答のヘッダー |
| `body` | `T` | 本文から読んだ値 |

- `headers` の名前は、サーバーの書き方によらず小文字です。大文字を含む名前では見つかりません（[W0241](../errors/effects.md#w0241)）。
- 別オリジンからの応答では、ブラウザが見せるヘッダーは `content-type` など一部だけです。ほかのヘッダーは、サーバーが `Access-Control-Expose-Headers` に書く必要があります。`set-cookie` は常に見えません。

## 6.1.4 `HttpError` {#http-error}

失敗したリクエストの `.err` には、`HttpError` が届きます。次のフィールドを持つレコードです。

| フィールド | 型 | 意味 |
|---|---|---|
| `status` | `HttpStatus` | 応答の状態コード。応答が無いときは 0 |
| `message` | `Text` | 失敗の理由 |
| `body` | `Option(Text)` | 応答の本文 |
| `headers` | `Map(Text, Text)` | 応答のヘッダー。[`HttpResponse`](#response) と同じ形。応答が無いときは空 |

値は、失敗の種類によって次のようになります。

| 失敗 | `status` | `message` | `body` |
|---|---|---|---|
| 200 番台でない応答 | 応答の状態コード | 状態コードに付いた説明。空のこともある | 応答の本文 |
| 本文を読めない、または型に合わない | 応答の状態コード | `"decode failed: "` で始まる理由 | 応答の本文 |
| 接続できない | 0 | ブラウザのエラーの文 | `None` |
| [`timeout`](./configuration.md) の時間切れ | 0 | `"timeout"` | `None` |
| [取り消し](../language/effects.md#cancel) | 0 | `"aborted"` | `None` |
| 送れないリクエスト（URL や内容が正しくない） | 0 | 理由 | `None` |

- 送り直すかどうかは、[`retry`](../language/effects.md#retry) で決めます。
- 状態コードごとの共通の処理は、[`on-401` など](./configuration.md#status-handlers)で決めます。
- テストなどプログラムの中で `HttpError` を作るときは、`headers` を省略できます。

### 失敗の内容が書かれた本文 {#error-body}

`body` は、届いた文字列のままです。サーバーが失敗の内容を JSON で返すときは、[`型.from-json`](../stdlib/functions.md#from-json) で読みます。

```kumiki fragment
type Refusal = {message: Text, errors: Map(Text, List(Text))}

slot refused : Map(Text, List(Text)) = {}
slot notice  : Text = ""

effect sign-up
    cap         = http.post
    in          = {name: Text}
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/users", body: Json($1), decode: Decoder.None}

reducer rejected
    on=sign-up.err($e, _)
    do= match Refusal.from-json($e.body.get-or("")) with
            | Ok(refusal) -> { refused := refusal.errors
                               notice  := refusal.message }
            | Err(_)      -> notice := $e.message
```

## 6.1.5 自動で付くヘッダー {#headers}

| ヘッダー | 付くとき |
|---|---|
| `Accept: application/json` | `decode` が `Decoder.Json`、または省略されている |
| `Content-Type` | [送る内容](#body)の表のとおり |

同じヘッダーを複数の場所で決めているときは、リクエストの `headers`、[アプリ全体の `headers`](./configuration.md#headers)、上の表の順に優先します。ヘッダーの名前は大文字と小文字を区別しません。`Multipart` の `Content-Type` は変えられません。

## 6.1.6 1 つのキーに複数の値 {#repeated}

`query`、`Form`、`Multipart` では、キーの値の代わりに `List` を書けます。キーは、リストの順に、値の数だけ送られます。

```kumiki fragment
effect upload
    cap         = http.post
    in          = {title: Text, photos: List(File)}
    out         = Result(Unit, HttpError)
    map-request = {
        url: "/api/albums",
        body: Multipart({"title": TextV($1.title), "photos": $1.photos.map(FileV($1))}),
        decode: Decoder.None
    }
```

| 値 | 送る内容 |
|---|---|
| `query: {"sort": "name", "tag": ["b", "a"]}` | `?sort=name&tag=b&tag=a` |
| `Form({"tag": ["b", "a"]})` | `tag=b&tag=a` |
| `Multipart({"photos": [FileV(x), FileV(y)]})` | `photos` という名前の 2 つの部分。`x`、`y` の順 |
| `query: {"tag": []}` | `tag` は送らない |

- ほかの場所の `Map` と違い、値が 1 つのキーとリストのキーを、同じ `Map` に書けます。`Map(Text, List(Text))` も、そのまま渡せます。
- 診断は、この値の型を `Text or List(Text)` と書きます。プログラムには書けません。
- ページの URL で繰り返されたキーの値は、[`route.query-all`](../routing/routes.md#route) で読みます。

## 6.1.7 リクエストの回数 {#again}

`emit` するたびに、リクエストを 1 回送ります。回数は、`effect` の `policy` で減らせます。

| したいこと | 書き方 |
|---|---|
| ページの複数の場所で使うデータを 1 回で読み込み、しばらく使い続ける | [`policy=share(fresh=30s)`](../language/effects.md#share) |
| データが変わった後に、もう一度読み込む | [`emit 名前.refetch(値)`](../language/effects.md#share) |
| ボタンが続けて押されても、2 回保存しない | [`policy=skip-while-running`](../language/effects.md#policy) |
| 最も新しいリクエストの結果だけを使う | [`policy=latest`](../language/effects.md#policy) |
| 失敗したリクエストを送り直す | [`retry`](../language/effects.md#retry) |
