# 2.6 重ねて表示する要素 {#overlays}

この節は、ほかの内容の上に出す要素と、開閉する要素を定義します。

```kumiki fragment
slot confirming : Bool = false

tile DeleteBtn = button(text="削除")
tile CancelBtn = button(text="やめる")

tile Dialog = modal(text("元に戻せません。"), CancelBtn)
                {title: "削除しますか", open: confirming, onClose: close}

reducer ask   on=ui.click(DeleteBtn) do= confirming := true
reducer close on=ui.click(CancelBtn) do= confirming := false
```

## 2.6.1 `modal`、`drawer`、`popover` {#opening}

この 3 つは、`open` が `true` の間だけ表示します。

| 要素 | 表示する場所 | ほかの部分の操作 |
|---|---|---|
| `modal` | 画面の中央。ほかのすべての上に重なる | できない |
| `drawer` | 画面の左端か右端。上から下まで | できる |
| `popover` | `popover` を書いた入れ物の横 | できる |

| 要素 | props | 型 | 意味 |
|---|---|---|---|
| すべて | `open` | `Bool` | `true` の間、表示する |
| すべて | `onClose` | `reducer` | ユーザーが閉じようとしたときに実行する（[閉じる](#closing)） |
| すべて | `title` | `Text` | 先頭に出す見出し。読み上げの名前にもなる |
| `drawer` | `side` | `Text` | `"left"`（省略時）か `"right"` |
| `popover` | `placement` | `Text` | 出す位置。`"top"`、`"bottom"`、`"left"`、`"right"`。省略すると、ほかの `tile` と同じように並べる |

次の例は、ボタンの下にメニューを出します。

```kumiki fragment
slot open : Bool = false

tile MenuBtn = button(text="メニュー")
tile Menu    = box(
                 MenuBtn,
                 popover(link("設定", to="/settings")) {open: open, placement: "bottom", onClose: toggle})

reducer toggle on=ui.click(MenuBtn) do= open := not open
```

### 閉じる {#closing}

閉じるのはプログラムです。ユーザーが閉じようとすると、`onClose` の `reducer` が動きます。`reducer` が `open` の値を変えなければ、開いたままです。

| ユーザーの操作 | `modal` | `drawer`、`popover` |
|---|---|---|
| Esc キーを押す | `onClose`。一番上のものだけ | `onClose`。一番上のものだけ |
| 外側を押す | `onClose` | `onClose` |
| 中を押す | 何もしない | 何もしない |

### フォーカス {#focus}

`modal` を開くと、中の最初の操作できる要素にフォーカスが移ります。[`auto-focus`](../forms/controls.md#common) を付けた要素があれば、そこに移ります。閉じると、開く前の要素に戻ります。

`drawer` と `popover` では、開いてもフォーカスは移りません。フォーカスが中にあるときに閉じると、開く前の要素に戻ります。

## 2.6.2 `tooltip` {#tooltip}

`tooltip` は、中身にマウスを重ねたときに、`text` の説明を出します。

| props | 型 | 意味 |
|---|---|---|
| `text` | `Text` | 説明 |
| `placement` | `Text` | `data-placement` 属性の値。CSS で位置を決めるときに使う |

```kumiki fragment
tile Help = tooltip(icon(name="info")) {text: "メールアドレスは公開されません"}
```

## 2.6.3 `details` {#details}

`details` は、見出しを押すたびに中身を開閉します。開閉はブラウザが行うので、`reducer` は不要です。

| props | 型 | 意味 |
|---|---|---|
| `summary` | `Text` | いつも表示する見出し |
| `open` | `Bool` | 最初から開いておくなら `true` |

```kumiki fragment
tile Faq = details(text("7 日以内なら返品できます。")) {summary: "返品できますか"}
```

## 2.6.4 `toast` {#toast}

`toast` は、短い通知の枠です。表示している間は消えません。時間がたつと消える通知には、[`toast` effect](./effects.md#toast) を使います。

| props | 型 | 意味 |
|---|---|---|
| `text` | `Text` | 通知の文 |
| `kind` | `Text` | `"info"`、`"success"`、`"warn"`、`"error"`。`data-level` 属性の値になる |
