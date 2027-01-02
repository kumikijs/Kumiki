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
- [`tab-stop`](../lifecycle/accessibility.md#keyboard) を書いた要素でも、`ui.key`、`ui.focus`、`ui.blur` は起きます。
- `link` を押しても `ui.click` は起きません。ページの移動は[ルートのイベント](../routing/events.md)で受け取ります。
- 日本語などの変換中に押したキーと、変換を確定する Enter では、`ui.key` は起きません。
- 画面の更新で要素が消えたり動いたりしても、`ui.focus`、`ui.blur`、`ui.change` は起きません。起きるのは、ユーザーが操作したときだけです。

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
| `ui.key` | すべて | `shift` `ctrl` `alt` `meta` | `Bool` | そのキーを押したままなら `true`。AltGr はどれにもならない |

同じ名前のデータの props とフィールドがあるときは、フィールドの値になります。無いフィールドを読むと [E0108](../errors/expressions.md#e0108) です。

```kumiki fragment
slot quantities : Map(Text, Int) = {}

tile Quantity in=Text = select(options=[{label: "1 個", value: 1}, {label: "2 個", value: 2}]) {itemId: $1}

reducer choose
    on=ui.change(Quantity)
    do= quantities[$event.itemId] := $event.value
```

スマートフォンのキーボードでは、`ui.key` の `key` が `"Unidentified"` になることがあります。入力された文字は `ui.input` で読みます。

## 2.8.3 キーの指定 {#keys}

`ui.key(Tile)` は、すべてのキーを受け取ります。特定のキーだけを受け取るには、`tile` の後に書きます。

```kumiki fragment
slot stars : Int = 3

tile Stars = button(text="星 " + stars.show)

reducer fewer on=ui.key(Stars, "ArrowLeft", "ArrowDown") do= stars := stars - 1
reducer more  on=ui.key(Stars, "ArrowRight", "ArrowUp") do= stars := stars + 1
```

| 部分 | 書き方 |
|---|---|
| 文字を入力するキー | `"a"`、`"?"` などの文字。英字は小文字で書く |
| それ以外のキー | `"Enter"` `"Tab"` `"Space"` `"Escape"` `"Backspace"` `"Delete"` `"Insert"` `"ArrowUp"` `"ArrowDown"` `"ArrowLeft"` `"ArrowRight"` `"Home"` `"End"` `"PageUp"` `"PageDown"` `"ContextMenu"`、`"F1"` から `"F12"` |
| 一緒に押すキー | `"shift+Enter"`、`"mod+s"` のように、キーの前に `shift` `ctrl` `alt` `meta` `mod` と `+` を付ける。`mod` は、Apple の端末では Command、ほかでは Ctrl |

- 指定したキーでは、ブラウザの動作が起きません。矢印キーでスクロールせず、Enter で改行もフォームの送信もしません。ほかのキーの動作は変わりません。
- 一緒に押すキーは、一致している必要があります。`"Enter"` は Shift+Enter を受け取りません。
- `"?"` のように Shift で入力する文字は、`shift` を付けずに書きます。
- Apple の端末では、Option を押すと別の文字になります。そのため `"alt+1"` や `"alt+/"` は、US 配列でその文字がある位置のキーを受け取ります。
- キーは、フォーカスのある要素で押されます。ページ全体のショートカットも、フォーカスが `tile` の中の要素にあるときだけ動きます。
- `"mod+w"` など、ブラウザが自分で使うショートカットは受け取れません。
- ほかの書き方をすると [E0251](../errors/reducers.md#e0251) です。
