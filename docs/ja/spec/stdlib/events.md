# 2.8 UI イベント {#events}

UI イベントは、ユーザーが要素を操作したときに起きます。`reducer` の [`on=ui.…`](../language/reducers.md#triggers) か、要素の[イベントハンドラ](../language/tiles.md#handlers)で受け取ります。

## 2.8.1 イベントの種類 {#kinds}

| イベント | ハンドラ | 起きるとき | 起きる要素 |
|---|---|---|---|
| `ui.click` | `onClick` | 押した | `button` `check` `switch` `radio` |
| `ui.submit` | `onSubmit` | フォームを[送信した](../forms/form.md#submit) | `form` |
| `ui.input` | `onInput` | 文字を変えるたび | `input` `textarea` `editable` |
| `ui.change` | `onChange` | 値を決めた。文字の入力では、Enter を押したか、フォーカスが外れたとき | `input` `textarea` `select` `check` `radio` `switch` `slider` |
| `ui.key` | `onKeyDown` | フォーカスがある要素でキーを押した | `button` `link` `video` `input` `textarea` `editable` `select` `slider` `check` `radio` `switch` |
| `ui.focus` | `onFocus` | フォーカスが入った | `button` `link` `video` `input` `textarea` `editable` `select` `slider` |
| `ui.blur` | `onBlur` | フォーカスが外れた | `ui.focus` と同じ |
| `ui.hover` | `onMouseEnter` | マウスが入った | すべての要素 |

- 起きない要素にイベントを指定すると、警告 [W0212](../errors/reducers.md#w0212)（`on=`）か [W0213](../errors/tiles.md#w0213)（ハンドラ）が出ます。
- `link` を押しても `ui.click` は起きません。ページの移動は[ルートのイベント](../routing/events.md)で受け取ります。
- 日本語などの変換中に押したキーと、変換を確定する Enter では、`ui.key` は起きません。
- 画面の更新で要素が消えたり動いたりしても、`ui.focus`、`ui.blur`、`ui.change` は起きません。起きるのは、ユーザーが操作したときだけです。

次の例は、Enter キーで送信します。

```kumiki fragment
slot draft : Text       = ""
slot sent  : List(Text) = []

tile Message = input(bind=draft, placeholder="メッセージ")

reducer send
    on=ui.key(Message)
    do= if $event.key == "Enter" && draft != "" then {
          sent := sent.push(draft)
          draft := ""
        }
```

## 2.8.2 イベントの値 {#payload}

`reducer` は、`$event` で次の値をまとめたレコードを読みます。`$el` も同じレコードです。

- イベントが起きた要素の、データの [props](../language/tiles.md#props)（`{todoId: id}` の `todoId` など）
- イベントごとに決まっている、次のフィールド

| イベント | 要素 | フィールド | 型 | 値 |
|---|---|---|---|---|
| `ui.input` | `input` `textarea` `editable` | `value` | `Text` | 入力中の文字列 |
| `ui.change` | `input` `textarea` | `value` | `Text` | 入力した文字列。`type="number"` でも `Text` |
| `ui.change` | `input(type="file")` | `files` | `List(File)` | 選んだ[ファイル](./types.md#file) |
| `ui.change` | `select` | `value` | 選択肢の `value` の型 | 選んだ選択肢の `value` |
| `ui.change` | `slider` | `value` | `Int`。`min` か `step` が `Float` なら `Float` | 選んだ数値 |
| `ui.change` | `check` `switch` `radio` | `checked` | `Bool` | 選ばれていれば `true` |
| `ui.key` | すべて | `key` | `Text` | キーの名前。`"Enter"`、`"Escape"`、`"a"` など |
| `ui.key` | すべて | `code` | `Text` | キーの位置。`"KeyA"` など |

同じ名前のデータの props とフィールドがあるときは、フィールドの値になります。無いフィールドを読むと [E0108](../errors/expressions.md#e0108) です。

```kumiki fragment
slot quantities : Map(Text, Int) = {}

tile Quantity in=Text = select(options=[{label: "1 個", value: 1}, {label: "2 個", value: 2}]) {itemId: $1}

reducer choose
    on=ui.change(Quantity)
    do= quantities[$event.itemId] := $event.value
```

スマートフォンのキーボードでは、`ui.key` の `key` が `"Unidentified"` になることがあります。入力された文字は `ui.input` で読みます。
