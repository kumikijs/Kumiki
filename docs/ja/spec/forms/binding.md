# 5.1 `bind` {#bind}

`bind` は、入力要素と `slot` を結び付けます。要素は `slot` の値を表示し、ユーザーが入力すると `slot` の値が変わります。

```kumiki fragment
slot draft : Text where len-lt(280) = ""

tile Compose = column(
    textarea(bind=draft, rows=3, aria-label="本文"),
    text(draft.length.show + " / 280"),
    button(text="投稿する", disabled=draft.is-empty))
```

ページを開き直すと、要素は `slot` の初期値を表示します。ブラウザの「戻る」で戻ったときも、前に入力した文字は戻りません。残すには、[`slot` を保存](../http/storage.md)します。

## 5.1.1 書ける対象 {#targets}

`bind` には、`slot` か、`slot` の中の場所を書きます。

| 書き方 | 対象 |
|---|---|
| `bind=name` | `slot` そのもの |
| `bind=form.email` | レコードのフィールド |
| `bind=items[i].title` | `List` の位置 `i`、または `Map` のキー `i` の要素のフィールド |
| `bind=draft.get.title` | `Option` の `Some`、または `Result` の `Ok` の中身のフィールド |

これらは[代入](../language/reducers.md#assignment)の左辺に書ける場所と同じです。

- `for` の変数や `tile` の引数 `$1` などの値には結び付けられません（[E0229](../errors/forms.md#e0229)）。一覧の行を編集するには、`Map` のキーを使って `slot` から書きます。
- 途中にメソッドの呼び出しなどを含む式は書けません（[E0602](../errors/reducers.md#e0602)）。
- `items[i]` の要素が無いときは、読むときと同じく[パニック](../lifecycle/errors.md#panic)になります。

```kumiki fragment
type Todo = {text: Text}

slot todos : Map(Text, Todo) = {"a": {text: "牛乳を買う"}}

tile Todos = column(
    for id in todos.keys
        input(bind=todos[id].text, aria-label="内容") {key: id})
```

## 5.1.2 要素と型 {#types}

| 要素 | 結び付けられる型 |
|---|---|
| `input` | `type` による（[次の表](#input-types)） |
| `textarea`、`editable` | `Text` |
| `check`、`switch` | `Bool` |
| `radio` | `value` に書いた値の型 |
| `select` | `options` の `value` の型 |
| `slider` | `Int`、`Float`。`Int` のときは `min` と `step` も `Int` |

### `input` の `type` と型 {#input-types}

| `type` | `Text` | `Int`、`Float` | `Time` |
|---|---|---|---|
| `text`（省略時）、`email`、`password`、`url`、`search`、`tel`、`time`、`month`、`week`、`color` | できる | できない | できない |
| `number` | できる | できる | できない |
| `date`、`datetime-local` | できる | できない | できる |

- 合わない型は [E0226](../errors/forms.md#e0226) です。`check`、`switch`、`radio`、`select` では [E0201](../errors/types.md#e0201) です。
- `bind` を受け取らない要素や、`tile` の呼び出しに書くと [E0243](../errors/forms.md#e0243) です。`tile` で包むときは、本体の中の要素に書きます。

### 空にできる `input` {#optional}

`input` は、`Int`、`Float`、`Time` の `Option` にも結び付けられます。入力欄が空なら `None`、空でなければ入力欄の値の `Some` です。

```kumiki fragment
slot age : Option(Int where between(0, 120)) = None
slot due : Option(Time)                      = None

tile Task = column(
    input(bind=age, type="number", aria-label="年齢"),
    error(field=age),
    input(bind=due, type="date", aria-label="期限"))
```

- `type` には、`Option` の中の型に合うものを前の表から選びます。
- ほかの `Option` は、そのままでは結び付けられません。`when(nick.is-some, input(bind=nick.get))` のように、中身がある間だけ要素を表示し、`.get` で結び付けます。

## 5.1.3 受け付けない値 {#refused}

次の値は `slot` に入りません。`slot` は、最後に受け付けた値のままです。

| 入力 | 例 |
|---|---|
| 型の[条件](../language/types.md#refinement)を満たさない値 | `Text where len-lt(280)` に 280 文字以上 |
| 型として読めない文字 | `Int` に `1.5` や空の文字列 |

- 入力欄には、入力した文字が残ります。
- [`error(field=…)`](./validation.md#error) は、入力欄に残った値について理由を表示します。
- 例外として、`slot` の初期値は、型の条件を満たさなくても受け付けます。初期値が `""` の入力欄は、空に戻せます。
- `reducer` が同じ場所に別の値を代入すると、入力欄はその値になります。IME で変換中の文字は、変換が確定するまで入力欄に残ります。

## 5.1.4 `bind` を使わない入力 {#one-way}

`value` に式を書くと、その値を表示するだけで、`slot` には書き込みません。入力の結果は、[UI イベント](../stdlib/events.md)の `reducer` で受け取ります。入力を受け付けるかどうかを `reducer` で決めるときに使います。

```kumiki fragment
slot toppings : Set(Text) = {}

tile Topping in=Text = check(value=toppings.has($1), label=$1) {name: $1}
tile Menu = column(Topping("チーズ"), Topping("卵"), Topping("海苔"))

reducer pick
    on=ui.change(Topping)
    do= if toppings.has($el.name) || toppings.size < 2
            then toppings := toppings.toggle($el.name)
            else ()
```

| 要素 | 値を渡す props | 表示が `value` の値に戻るとき |
|---|---|---|
| `check`、`switch`、`select` | `value` | 変えるたび |
| `radio` | `selected`。`value` は選ばれたときの値 | 変えるたび |
| `slider` | `value` | 変えるたび、ドラッグ中は離したとき |
| `input`、`textarea` | `value` | `ui.input` の `reducer` があれば入力するたび、無ければ入力欄を離れたとき |
| `editable` | `text` | 同上 |

`bind` と一緒に書いた `value`（`radio` では `selected`）は使われません（[W0216](../errors/forms.md#w0216)）。
