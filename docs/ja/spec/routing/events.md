# 3.3 ルートのイベント {#route-events}

ページに入ったときや離れるときに、`reducer` を実行できます。データの読み込み、ログインの確認、保存していない変更の確認に使います。

```kumiki
slot todo    : Text = ""
slot editing : Bool = false

effect load-todo
    cap         = http.get
    in          = {id: Text}
    out         = Result(Text, HttpError)
    map-request = {url: "/api/todos/{id}", params: {"id": $1.id}, decode: Decoder.Text}

reducer open
    on=route.enter("/todos/:id")
    do= emit load-todo({id: $route.params.get-or("id", "")})

reducer close
    on=route.leave("/todos/:id")
    do= editing := false

reducer loaded on=load-todo.ok($text, _) do= todo := $text
reducer failed on=load-todo.err(_, _)    do= todo := "読み込めませんでした"

tile Home   = page(link(to="/todos/1", text="予定 1"))
tile Detail = page(text(todo), check(bind=editing, label="編集する"))

app Todos
    caps   = [http.get]
    routes = {"/" -> Home, "/todos/:id" -> Detail}
    init   = []
```

| イベント | 起きるとき |
|---|---|
| `route.enter("パターン")` | そのルートに入った直後。アプリを開いたときの最初のルートでも起きる |
| `route.leave("パターン")` | そのルートから離れる直前 |
| `route.error("パターン")` | そのルートの表示中にパニックが起きたとき（[ルートのエラー](../lifecycle/errors.md#route-error)） |

- 引数には、`routes` か [`sub-routes`](./nested.md) に `->` で書いたパターンを、同じ文字列で書きます。無いパターンは [E0228](../errors/routes.md#e0228) です。実際のパスや、`"/*"` で「すべてのルート」を表すことはできません。
- `reducer` の中では、`$route` でルートを読めます。型は [`route`](./routes.md#route) と同じです。`route.enter` では入ったルート、`route.leave` では離れるルートの値です。

## 3.3.1 起きる順序 {#order}

| 移動 | 起きるイベント |
|---|---|
| 別のパスへ移動する。パターンが同じでもよい | 元のルートの `route.leave`、次のルートの `route.enter` |
| 同じパスとクエリの、ハッシュ付きの行き先（`#faq`）へ移動する | なし |
| それ以外の、同じパスへ移動する。今と同じ URL でもよい | `route.enter` |
| アプリを開く | `app.start`、`route.enter` |

- [サーバーで描画する](../runtime/ssr.md#server)とき、ページの `route.enter` は、`app.start` より前にサーバーで起きます。
- [入れ子のルート](./nested.md)では、`route.enter` は親、子の順に、`route.leave` は子、親の順に起きます。
- 同じイベントを受け取る `reducer` は、書いた順に実行します。
- `reducer` が `navigate` か `navigate-replace` を発行すると、その移動が始まり、残りの `reducer` は実行されません。

## 3.3.2 入るときの確認 {#enter-guard}

ページを見せる条件があるときは、`route.enter` の `reducer` で `navigate-replace` を発行して、別のページへ移します。

```kumiki
type Session = Unknown | SignedOut | SignedIn(Text)

slot session : Session = Unknown

effect load-session
    cap         = storage.read
    in          = Unit
    out         = Result(Option(Text), Text)
    map-request = {key: "session", decode: Decoder.Json(Text)}

reducer start
    on=app.start
    do= emit load-session()

reducer session-loaded
    on=load-session.ok($name, _)
    do= session := match $name with | Some(name) -> SignedIn(name) | None -> SignedOut
        emit navigate-replace({path: route.path, query: route.query})

reducer session-unread
    on=load-session.err(_, _)
    do= session := SignedOut
        emit navigate-replace({path: route.path, query: route.query})

reducer require-session
    on=route.enter("/inbox")
    do= if session == SignedOut then emit navigate-replace({path: "/login"}) else ()

tile Login = page(heading("ログイン"))
tile Inbox = page(
    match session with
        | SignedIn(name) -> heading(name + " の受信箱")
        | Unknown        -> spinner()
        | SignedOut      -> text(""))

app Guarded
    caps   = [storage.read, nav.replace]
    routes = {"/" ->> "/inbox", "/inbox" -> Inbox, "/login" -> Login}
    init   = []
```

最初のルートの `route.enter` は、`init` や `app.start` で発行した `effect` の結果が届く前に起きます。上の例では、次のように扱います。

- まだ結果が届いていないことを `Unknown` で表し、その間はどこへも移動しません。
- 結果が届いたら、同じパスへ `navigate-replace` を発行します。`route.enter` がもう一度起き、確定した `session` で確認します。

## 3.3.3 離れるときの確認 {#leave-guard}

`route.leave` の `reducer` で [`confirm`](../stdlib/effects.md#confirm) を発行すると、答えるまで移動を止めます。

```kumiki
slot memo  : Text = ""
slot saved : Text = ""

reducer guard
    on=route.leave("/edit")
    do= if memo != saved
            then emit confirm({title: "変更を破棄しますか", onYes: discard, onNo: stay})
            else ()

reducer discard on=confirm.answer do= memo := saved
reducer stay    on=confirm.answer do= ()

tile Home = page(link(to="/edit", text="編集する"))
tile Edit = page(textarea(bind=memo, aria-label="メモ"), link(to="/", text="戻る"))

app Editor
    caps   = [notification.show]
    routes = {"/" -> Home, "/edit" -> Edit}
    init   = []
```

| 答え | 動作 |
|---|---|
| はい | `onYes` の `reducer` を実行し、移動する |
| いいえ | `onNo` の `reducer` を実行し、移動をやめる。URL と履歴は元のまま |

- 答えるまで、元のページを表示し続けます。`route` の値も変わりません。
- 答える前に別の移動が始まると、ダイアログを閉じ、新しい移動で置き換えます。`onYes` も `onNo` も実行しません。
- 移動を止めるのは、`route.leave` の `reducer` が発行した `confirm` だけです。
- タブを閉じる、再読み込みする、別のサイトへ移る操作は止められません。
