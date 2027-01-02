# 2.10 標準 effect {#effects}

標準 effect は、定義せずに `emit` できる [`effect`](../language/effects.md) です。`app` の [`caps`](../language/app.md#caps) に、対応する capability が必要です（無いと [E0301](../errors/effects.md#e0301)）。

| effect | capability | 動作 |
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
- `policy` や `retry` は付けられません。付けたいときは、[同じ capability の `effect`](./capabilities.md#requests) を定義します。

## 2.10.1 `toast` {#toast}

画面の右下に通知を出します。複数の通知は積み重なります。

| フィールド | 型 | 省略 | 意味 |
|---|---|---|---|
| `kind` | `Text` | できない | `"info"`、`"success"`、`"warn"`、`"error"` |
| `text` | `Text` | できない | 通知の文 |
| `duration` | `Option(Duration)` | できる | 表示する時間。省略すると `kind` で決まる。`Some(Duration.ms(0))` は、閉じるまで表示する |

| `kind` | 省略したときの時間 |
|---|---|
| `"info"`、`"success"` | 3 秒 |
| `"warn"` | 5 秒 |
| `"error"` | 閉じるまで表示する |

通知は、閉じるボタンか、ボタンにフォーカスがあるときの Esc キーで閉じられます。

## 2.10.2 `confirm` {#confirm}

確認のダイアログを出します。ユーザーの答えに応じて、指定した `reducer` を実行します。

| フィールド | 型 | 省略 | 意味 |
|---|---|---|---|
| `title` | `Text` | できない | 見出し |
| `message` | `Text` | できる | 説明 |
| `onYes` | `reducer` の名前 | できない | 「はい」を選んだときに実行する |
| `onNo` | `reducer` の名前 | できない | 「いいえ」を選んだときに実行する |

```kumiki fragment
slot items : List(Text) = ["a", "b"]

tile ClearBtn = button(text="すべて削除")

reducer ask
    on=ui.click(ClearBtn)
    do= emit confirm({title: "削除しますか", message: "元に戻せません", onYes: clear, onNo: keep})

reducer clear on=ui.click(_) do= items := []
reducer keep  on=ui.click(_) do= ()
```

`on=ui.click(_)` は、どの `tile` も対象にしない[セレクタ](../language/reducers.md#selectors)です。ダイアログからだけ実行する `reducer` に使います。ダイアログから実行されるときは、`$event` などの値を読めません。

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
