# 2.10 標準の `effect` {#effects}

標準の `effect` は、定義せずに `emit` できる [`effect`](../language/effects.md) です。`app` の [`caps`](../language/app.md#caps) に、対応するケイパビリティが必要です（無いと [E0301](../errors/effects.md#e0301)）。

| effect | ケイパビリティ | 動作 |
|---|---|---|
| `navigate` | `nav.push` | ページを移動する（[`navigate`](../routing/navigation.md#navigate)） |
| `navigate-replace` | `nav.replace` | 履歴を残さずに移動する（[`navigate`](../routing/navigation.md#navigate)） |
| `navigate-back` | `nav.back` | 前のページに戻る（[`navigate`](../routing/navigation.md#navigate)） |
| [`toast`](#toast) | `notification.show` | 短い通知を出す |
| [`confirm`](#confirm) | `notification.show` | はい・いいえで答える確認を出す |
| [`log`](#log) | `log.write` | コンソールに出力する |
| [`scroll-to`](#scroll-to) | 不要 | ページをスクロールする |

```kumiki fragment
slot saved : Bool = false

tile SaveBtn = button(text="保存")

reducer save
    on=ui.click(SaveBtn)
    do= saved := true
        emit toast({kind: "success", text: "保存しました"})
```

- 引数は 1 つのレコードです。表で「省略できる」としたフィールドだけを省略できます（ほかを省略すると [E0214](../errors/types.md#e0214)）。
- 結果は `Unit` です。失敗したときの `.err` の値は `{message: Text}` です。
- `policy` や `retry` は付けられません。付けたいときは、[同じケイパビリティの `effect`](./capabilities.md#requests) を定義します。

## 2.10.1 `toast` {#toast}

画面の右下に通知を出します。複数の通知は積み重なります。

| フィールド | 型 | 省略 | 意味 |
|---|---|---|---|
| `kind` | `Text` | できない | `"info"`、`"success"`、`"warn"`、`"error"` |
| `text` | `Text` | できない | 通知の文 |
| `duration` | `Option(Duration)` | できる | 表示する時間。省略すると `kind` で決まる。`Some(Duration.ms(0))` は、閉じるまで表示する |
| `dismiss` | `Text` | できる | 閉じるボタンの名前。省略すると `"Dismiss"` |

| `kind` | 省略したときの時間 |
|---|---|
| `"info"`、`"success"` | 3 秒 |
| `"warn"` | 5 秒 |
| `"error"` | 閉じるまで表示する |

通知は、閉じるボタンか、ボタンにフォーカスがあるときの Esc キーで閉じられます。

## 2.10.2 `confirm` {#confirm}

確認のダイアログを出します。ユーザーの答えに応じて、指定した `reducer` を実行します。ダイアログの見た目は、アプリの[テーマ](../style/theme.md)に従います。

| フィールド | 型 | 省略 | 意味 |
|---|---|---|---|
| `title` | `Text` | できない | 見出し |
| `message` | `Text` | できる | 説明 |
| `yes` | `Text` | できる | 「はい」のボタンの文字。省略すると `"Yes"` |
| `no` | `Text` | できる | 「いいえ」のボタンの文字。省略すると `"No"` |
| `value` | 任意の型 | できる | 答えの `reducer` に渡す値 |
| `onYes` | `reducer` の名前 | できない | 「はい」を選んだときに実行する |
| `onNo` | `reducer` の名前 | できない | 「いいえ」を選んだときに実行する |

```kumiki fragment
slot files : List(Text) = ["notes.txt", "draft.md"]

tile DeleteBtn in=Text = button(text=$1 + " を削除") {file: $1}

reducer ask
    on=ui.click(DeleteBtn)
    do= emit confirm({title:   $el.file + " を削除しますか",
                      message: "元に戻せません。",
                      yes:     "削除する",
                      no:      "やめる",
                      value:   $el.file,
                      onYes:   delete,
                      onNo:    keep})

reducer delete on=confirm.answer(file) do= files := files.filter($1 != file)
reducer keep   on=confirm.answer       do= ()
```

- `on=confirm.answer` は、答えから実行する `reducer` のイベントです。括弧の中の名前は `confirm` の `value` を表し、型も同じです。名前を書かないときは、括弧を省略できます。
- 値を読む `reducer` を指定した `confirm` には、`value` が必要です（無いと [E0214](../errors/types.md#e0214)）。同じ `reducer` を指定した `confirm` は、どれも同じ型の値を渡します（違うと [E0201](../errors/types.md#e0201)）。
- `on=confirm.answer` の `reducer` をどの `confirm` も指定していないときは、警告 [W0242](../errors/reducers.md#w0242) が出ます。
- `onYes` と `onNo` には、別のイベントの `reducer` も指定できます。そのときは、元のイベントの値を読めません（[E0245](../errors/reducers.md#e0245)）。
- 開いたときは、「いいえ」のボタンにフォーカスがあります。Esc キーは「いいえ」と答えます。

## 2.10.3 `log` {#log}

ブラウザのコンソールに出力します。

| フィールド | 型 | 省略 | 意味 |
|---|---|---|---|
| `level` | `Text` | できない | 重要度を表す文字列。`"info"`、`"error"` など |
| `message` | `Text` | できない | 出力する文 |
| `data` | `Map(Text, Text)` | できない | 一緒に出力する値。無ければ `{}` |

## 2.10.4 `scroll-to` {#scroll-to}

ページを指定の位置までスクロールします。

| フィールド | 型 | 省略 | 意味 |
|---|---|---|---|
| `x` | `Int` | できない | 左端からの距離（px） |
| `y` | `Int` | できない | 上端からの距離（px） |
