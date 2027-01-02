# 5.4 入力の検証 {#validation}

入力の条件は、調べる内容によって書く場所が違います。

| 条件 | 書く場所 | 例 |
|---|---|---|
| 1 つの値が満たす条件 | `slot` の[条件付きの型](../language/types.md#refinement) | `slot age : Int where between(0, 120) = 0` |
| 送信するときだけ必要な条件 | [入力要素の props](./form.md#submit) | `input(bind=name, required=true)` |
| 複数の値にまたがる条件 | `fn` と、それを使う `tile` と `reducer` | [パスワードの確認](#cross-field) |

## 5.4.1 `error` {#error}

`error` は、`field` に書いた場所の値が条件を満たさないときに、理由を表示する要素です。満たすときは何も表示しません。

```kumiki fragment
slot form-data : {email: Text where email, age: Int where between(0, 120)} = {email: "", age: 0}

tile Profile = form(
    input(bind=form-data.email, type="email", aria-label="メール"),
    error(field=form-data.email),
    input(bind=form-data.age, type="number", aria-label="年齢"),
    error(field=form-data.age),
    button(text="保存する", type="submit")) {novalidate: true}
```

- `field` には、[`bind`](./binding.md#targets) と同じ書き方で場所を書きます。ほかの式は [E0230](../errors/forms.md#e0230) です。
- レコードなどの場所を書くと、その中で理由のある入力欄のうち、ページで最初にあるものの理由を表示します。
- 判定するのは、入力欄に表示されている値です。入力欄が無ければ、`slot` の値です。
- 条件が複数あるときは、先に書いた条件から調べ、最初に満たさなかったものの理由を表示します。

理由は、その値を表示している入力欄の入力が終わるまで表示しません。

| 入力が終わる時 | 表示するもの |
|---|---|
| 入力欄で文字の入力や選択をして、そこから離れたとき | その入力欄の理由 |
| 入力欄を囲む `form` を送信したとき。[送信が止まった](./form.md#submit)ときも含む | `form` の中のすべての入力欄の理由 |

- 一度表示した後は、入力に合わせて理由が変わります。
- `reducer` が初期値に戻すと、また入力が終わるまで表示しません。
- 1 つの入力欄の値の中にある場所を書くと、その入力欄の入力が終わるまで待ちます。
- 待つ相手の入力要素も `form` も無いときは、すぐに表示します。
- `when="always"` と書くと、待たずに表示します。省略すると `when="visited"` です。

```kumiki fragment
slot nick : Text where len-gt(3) = "ab"

tile Nick = column(input(bind=nick, aria-label="ニックネーム"), error(field=nick, when="always"))
```

## 5.4.2 メッセージ {#messages}

`error` は、次の文を表示します。`theme` の `errors` に同じキーを書くと、その文に変わります。

| キー | 条件 | 初期の文 |
|---|---|---|
| `email` | `email` | Invalid email format |
| `url` | `url` | Invalid URL |
| `uuid` | `uuid` | Invalid identifier |
| `nonempty` | `nonempty` | Required |
| `len-eq` | `len-eq(N)` | Must be exactly N characters |
| `len-lt` | `len-lt(N)` | Must be less than N characters |
| `len-gt` | `len-gt(N)` | Must be more than N characters |
| `between` | `between(A, B)` | Must be between A and B |
| `positive` | `positive` | Must be positive |
| `negative` | `negative` | Must be negative |
| `regex` | `regex(P)` | Does not match pattern |
| `one-of` | `one-of(…)` | Must be one of: … |
| `int` | `Int` として読める | Must be a whole number |
| `float` | `Float` として読める | Must be a number |
| `time` | `Time` として読める | Must be a date |

```kumiki fragment
theme Ja = {
    errors: {
        email:    "メールアドレスの形で入力してください",
        nonempty: "入力してください",
        int:      "整数で入力してください"
    }
}
```

`errors` の文に、`N` などの値を埋め込むことはできません。

## 5.4.3 複数の値にまたがる条件 {#cross-field}

条件を `fn` で定義し、表示と送信の両方で使います。

```kumiki fragment
slot pw       : Text volatile = ""
slot pw-again : Text volatile = ""

fn matching(first: Text, second: Text) -> Bool = first == second

effect sign-up
    cap         = http.post
    in          = {password: Text}
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/sign-up", body: Json($1), decode: Decoder.None}

tile SignUpForm = form(
    input(bind=pw, type="password", required=true, aria-label="パスワード"),
    input(bind=pw-again, type="password", required=true, aria-label="パスワードの確認"),
    when(pw-again != "" && not matching(pw, pw-again), text("パスワードが一致しません")),
    button(text="登録する", type="submit"))

reducer submit
    on=ui.submit(SignUpForm)
    do= if matching(pw, pw-again) then emit sign-up({password: pw}) else ()

reducer signed-up on=sign-up.ok(_, _)  do= emit toast({kind: "success", text: "登録しました"})
reducer refused   on=sign-up.err(_, _) do= emit toast({kind: "error", text: "登録できませんでした"})
```
