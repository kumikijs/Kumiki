# 5.3 `form` {#form}

`form` は、入力要素をまとめて送信する要素です。送信は、`form` を包む `tile` の [`ui.submit`](../stdlib/events.md) で受け取ります。

```kumiki
slot email    : Text          = ""
slot password : Text volatile = ""
slot pending  : Bool          = false
slot failed   : Bool          = false

effect login
    cap         = http.post
    in          = {email: Text, password: Text}
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/login", body: Json($1), decode: Decoder.None}

tile LoginForm = form(
    label(text="メール", for="email"),
    input(bind=email, type="email", required=true) {id: "email"},
    label(text="パスワード", for="password"),
    input(bind=password, type="password", required=true) {id: "password"},
    when(failed, text("ログインできませんでした")),
    button(text="ログイン", type="submit", loading=pending))

reducer submit
    on=ui.submit(LoginForm)
    do= pending := true
        failed  := false
        emit login({email: email, password: password})

reducer logged-in
    on=login.ok(_, _)
    do= pending := false
        emit navigate({path: "/"})

reducer login-failed
    on=login.err(_, _)
    do= pending := false
        failed  := true

tile Home  = page(heading("ホーム"))
tile Login = page(LoginForm)

app LoginApp
    caps   = [http.post, nav.push]
    routes = {"/" -> Home, "/login" -> Login}
    init   = []
```

| props | 型 | 意味 |
|---|---|---|
| `auto-complete` | `Text` | `"off"` にすると、ブラウザの自動入力を使わない |
| `novalidate` | `Bool` | `true` にすると、[送信するとき](#submit)のブラウザの確認を行わない |

## 5.3.1 送信 {#submit}

次の操作でフォームが送信されます。

- `type="submit"` の `button`、または `type` の無い `button` を押す。
- 1 行の入力欄で Enter を押す。

送信されると、次の順に確認し、すべてを通ると `ui.submit` の `reducer` を実行します。

| 順序 | 確認 | 通らないとき |
|---|---|---|
| 1 | ブラウザが、`required`、`type`、`min`、`max`、`step`、`pattern` を確認する | ブラウザがメッセージを表示する |
| 2 | フォームの中で `bind` している `slot` が、型の[条件](../language/types.md#refinement)を満たしているか確認する | フォームの中の [`error`](./validation.md#error) が理由を表示し、条件に合わない最初の入力欄にフォーカスが移る |

- 2 の確認は、入力欄に表示されている値で行います。受け付けられなかった値が残っていると、送信されません。
- `ui.submit` の対象には、`form` を包む `tile` の名前を書きます。
- 送信の確認は、ユーザーに見せるためのものです。サーバーでも値を確認してください。
- 続けて送信すると、`reducer` はもう一度動きます。前のリクエストの実行中に送らないようにするには、`effect` に [`policy=skip-while-running`](../language/effects.md#policy) を付けます。実行中かどうかは [`名前.running`](../language/effects.md#running) で調べられるので、ボタンの表示も変えられます。

## 5.3.2 `required` {#required}

`required=true` の要素が空のとき、フォームは送信されません。

| 要素 | 空とみなす状態 |
|---|---|
| `input`、`textarea` | 文字が無い。`type="file"` ではファイルが無い |
| `check`、`switch` | オフ |
| `radio` | 同じ[組](./controls.md#radio)のどれも選ばれていない。`group` も `bind` も無いと確認されない（[W0226](../errors/forms.md#w0226)） |
| `select` | `placeholder` を表示しているか、空欄である |

ほかの要素に書くと [W0222](../errors/tiles.md#w0222) が出ます。

## 5.3.3 送信後に空にする {#clear}

`slot` に初期値を代入すると、入力欄も初期値に戻ります。初期値は、型の条件を満たさなくても代入できます。

```kumiki fragment
type Member = {name: Text where nonempty, email: Text where email}

slot members : List(Member) = []
slot draft   : Member       = {name: "", email: ""}

tile MemberForm = form(
    input(bind=draft.name, aria-label="名前"),
    error(field=draft.name),
    input(bind=draft.email, aria-label="メール"),
    error(field=draft.email),
    button(text="追加する", type="submit"))

reducer add
    on=ui.submit(MemberForm)
    do= members := members.push(draft)
        draft   := {name: "", email: ""}
```

初期値として書いていない場所には、条件を満たさない値を代入できません。上の例の `members` に、`name` が空の `Member` を加えることはできません。
