# 5.2 入力要素 {#controls}

この節は、ユーザーの操作を受け取る要素と、その props を定義します。値の受け渡しは [`bind`](./binding.md)、操作のイベントは [UI イベント](../stdlib/events.md) を参照してください。

```kumiki fragment
type Size = Small | Medium | Large

slot name    : Text = ""
slot size    : Size = Medium
slot gift    : Bool = false
slot amount  : Int  = 1
slot country : Text = "jp"

tile Order = column(
    label(text="名前", for="name"),
    input(bind=name) {id: "name", auto-complete: "name"},
    fieldset(
        radio(group="size", bind=size, value=Small, label="小"),
        radio(group="size", bind=size, value=Medium, label="中"),
        radio(group="size", bind=size, value=Large, label="大")) {legend: "大きさ"},
    check(bind=gift, label="贈り物にする"),
    slider(bind=amount, min=1, max=10, aria-label="個数"),
    select(bind=country, options=[{label: "日本", value: "jp"}, {label: "その他", value: "other"}]) {aria-label: "国"})
```

## 5.2.1 共通の props {#common}

| props | 型 | 使える要素 | 意味 |
|---|---|---|---|
| `bind` | `slot` の場所 | `button` 以外 | [`slot` と結び付ける](./binding.md) |
| `value` | 要素による | `button` `editable` 以外 | [`bind` を使わないときの値](./binding.md#one-way) |
| `disabled` | `Bool` | すべて | `true` の間、操作できない |
| `readonly` | `Bool` | `button` `select` 以外 | `true` の間、値を変えられない。フォーカスはできる |
| `required` | `Bool` | `input` `textarea` `select` `check` `radio` `switch` | [必須にする](./form.md#required) |
| `placeholder` | `Text` | `input` `textarea` `select` | 空のときに表示する文 |
| `auto-focus` | `Bool` | すべて | [表示したときにフォーカスする](#auto-focus) |
| `auto-complete` | `Text` | `button` `editable` 以外 | ブラウザの自動入力の種類。HTML の `autocomplete` の値 |
| `id` | `Text` | すべて | [`label`](#label) から参照する名前 |

`disabled` にレコードを書くと、[無効のときのスタイル](../style/props.md#states)になります。

## 5.2.2 `button` {#button}

| props | 型 | 意味 |
|---|---|---|
| `text` | `Text` | ボタンの文字 |
| `type` | `"submit"` `"button"` `"reset"` | フォームの中での働き。省略すると `"submit"`。ほかの値は [E0201](../errors/types.md#e0201) |
| `loading` | `Bool` | `true` の間、回転する印を出し、操作できなくする |
| `variant` | `Text` | `data-kumiki-variant` 属性。ページの CSS で見た目を分けるために使う |

- フォームの中のボタンは、`type` を書かないとフォームを送信します。送信しないボタンには `type="button"` を書きます。
- `"reset"` は、入力欄の表示だけを初期値に戻します。`slot` の値は変わらないので、フォームを空にするには [`reducer` で代入](./form.md#clear)します。

## 5.2.3 `input` {#input}

`input` の種類は `type` で決めます。

| `type` | 用途 |
|---|---|
| `"text"`（省略時）、`"search"`、`"email"`、`"url"`、`"tel"`、`"password"` | 1 行の文字 |
| `"number"` | 数値 |
| `"date"`、`"datetime-local"`、`"time"`、`"month"`、`"week"` | 日付と時刻 |
| `"color"` | 色 |
| `"file"` | [ファイル](#file) |

| props | 使える `type` | 意味 |
|---|---|---|
| `min`、`max` | `number`、日付と時刻 | 最小値と最大値 |
| `step` | `number`、日付と時刻 | 値の刻み |
| `pattern` | 1 行の文字 | 値が満たす正規表現 |
| `accept` | `file` | 選べるファイルの種類。`"image/*"` など |
| `multiple` | `file` | `true` にすると、複数選べる |

- `min`、`max`、`step`、`pattern` は、[フォームを送信するとき](./form.md#submit)にブラウザが確認します。範囲の外の値も `slot` には入ります。`slot` が常に守る条件は、[条件付きの型](../language/types.md#refinement)で書きます。
- `min` と `max` には、`date` と `datetime-local` で `Time` も書けます。
- `accept` と `multiple` をほかの `type` に書くと [E0206](../errors/forms.md#e0206) です。

## 5.2.4 `textarea` と `editable` {#textarea}

| 要素 | 内容 | props |
|---|---|---|
| `textarea` | 複数行の入力欄 | `rows`（表示する行数） |
| `editable` | 周りの文字と同じ見た目の、編集できる文字 | `text`（`bind` を使わないときの値） |

どちらも、値は改行を `"\n"` とする `Text` です。`editable` に書式付きの文字を貼り付けると、文字だけが残ります。どちらも、複数行の入力欄として読み上げられます。

Enter でメッセージを送信するには、イベントに[キーを指定します](../stdlib/events.md#keys)。Shift+Enter では改行します。

```kumiki fragment
slot draft : Text       = ""
slot sent  : List(Text) = []

tile Message = textarea(bind=draft, rows=3, aria-label="メッセージ")

reducer send
    on=ui.key(Message, "Enter")
    do= if not draft.trim.is-empty then {
          sent := sent.push(draft)
          draft := ""
        }
```

## 5.2.5 `check` と `switch` {#check}

どちらも、オンとオフを切り替えます。`check` はチェックボックスです。`switch` は、溝の上をつまみが動く見た目で、「スイッチ」と読み上げられます。

| props | 型 | 意味 |
|---|---|---|
| `label` | 何でもよい | 横に表示する文字。[`show`](../stdlib/values.md#show) の結果を表示する |

## 5.2.6 `radio` {#radio}

`radio` は、組の中から 1 つを選びます。同じ `group` のもの、`group` が無ければ同じ `bind` のものが 1 つの組です。Tab では組ごとに 1 回止まり、組の中は矢印キーで移ります。幅ごとのレイアウトなどで同じ組を 2 回表示すると、両方に選択が出ます。

| props | 型 | 意味 |
|---|---|---|
| `group` | `Text` | 組の名前。`bind` があれば省略できる |
| `value` | `bind` の型 | 選ばれたときに `slot` に入る値。`bind` を使うときは省略できない（[E0225](../errors/forms.md#e0225)） |
| `selected` | `Bool` | `bind` を使わないときに、選ばれているか |
| `label` | 何でもよい | 横に表示する文字 |

`name` は `group` の別名です。両方を書くと、`group` を使います（[W0217](../errors/forms.md#w0217)）。

## 5.2.7 `select` {#select}

| props | 型 | 意味 |
|---|---|---|
| `options` | `List({label: Text, value: 型})` | 選択肢。`label` を表示し、選ばれると `value` が `slot` に入る |
| `placeholder` | `Text` | どの選択肢の `value` とも一致しないときに表示する文 |

- `value` には、ユニオン型の値も使えます。
- 今の値と一致する選択肢がないとき、`placeholder` の無い `select` は空欄になります。このときは、先頭のものも含めて、どの選択肢も選べます。
- `slot` の初期値がどの選択肢の `value` とも一致せず、`placeholder` も無いと、警告 [W0240](../errors/forms.md#w0240) になります。

## 5.2.8 `slider` {#slider}

| props | 型 | 意味 |
|---|---|---|
| `min`、`max` | `Int` か `Float` | 範囲。省略すると 0 と 100 |
| `step` | `Int` か `Float` | 刻み。省略すると 1 |

## 5.2.9 `label` と `fieldset` {#label}

入力要素には、読み上げに使う名前を付けます。

| 付け方 | 使う場面 |
|---|---|
| `label(text="名前", for="name")` | 入力欄の外に名前を表示する。名前を押すと、入力欄にフォーカスが移る。`for` は入力欄の `id` |
| `label="…"` | `check`、`switch`、`radio` の横に表示する |
| `aria-label: "…"` | 名前を画面に表示しない |

`fieldset` は、関連する入力をまとめる入れ物です。`legend` が、まとまりの名前になります。

## 5.2.10 ファイル {#file}

`input(type="file")` で選んだファイルは、`ui.change` の `$event.files` で受け取ります。`bind` は使えません（[E0205](../errors/forms.md#e0205)）。

```kumiki fragment
slot avatar : Option(File) = None

effect upload
    cap         = http.post
    in          = File
    out         = Result(Unit, HttpError)
    map-request = {url: "/api/avatar", body: Multipart({file: FileV($1)}), decode: Decoder.None}

tile Picker  = input(type="file", accept="image/*", aria-label="画像")
tile SendBtn = button(text="送信する", type="button")
tile Avatar  = column(
    Picker,
    when(avatar.is-some, image(src=file-url(avatar.get), alt="選んだ画像")),
    SendBtn)

reducer pick
    on=ui.change(Picker)
    do= avatar := $event.files.head

reducer send
    on=ui.click(SendBtn)
    do= match avatar with
            | Some(file) -> emit upload(file)
            | None       -> ()

reducer sent   on=upload.ok(_, _)  do= avatar := None
reducer unsent on=upload.err(_, _) do= emit toast({kind: "error", text: "送信できませんでした"})
```

- [`File`](../stdlib/types.md#file) は、名前、大きさ、種類を持つ値です。
- [`file-url`](../stdlib/functions.md) は、`File` を `image` の `src` に使える URL にします。
- ファイルの送信は [`Multipart`](../http/requests.md#body) で行います。

## 5.2.11 `auto-focus` {#auto-focus}

`auto-focus=true` の要素は、次のときに 1 回だけフォーカスを受け取ります。

- アプリの起動、ルートの移動、`when`、`if`、`match` の切り替えで表示されたとき。
- 入っている `modal`、`drawer`、`popover` が開いたとき。
- `auto-focus` が `true` に変わったとき、入っている要素の `hidden` が `false` に変わったとき。

同時に複数が表示されたときは、先に書いた要素が受け取ります。

`auto-focus` は、入力要素のほかに、`link`、`details`、`video` と、[`tab-stop`](../lifecycle/accessibility.md#keyboard) を書いた要素でも使えます。
