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
| `modal` | 画面の中央。ほかのすべての上に重なる | できない。暗くなり、スクロールもしない |
| `drawer` | 画面の左端か右端。上から下まで。ほかのすべての上に重なる | できない。暗くなり、スクロールもしない |
| `popover` | `popover` を書いた入れ物の横。ページのほかの部分の上に重なる | できる |

いくつか開いているときは、最後に開いたものが一番上になります。まわりの `tile` の `z-index`、`transform`、`overflow` には影響されません。

| 要素 | props | 型 | 意味 |
|---|---|---|---|
| すべて | `open` | `Bool` | `true` の間、表示する |
| すべて | `onClose` | `reducer` | ユーザーが閉じようとしたときに実行する（[閉じる](#closing)） |
| すべて | `title` | `Text` | 先頭に出す見出し。読み上げの名前にもなる |
| `drawer` | `side` | `Text` | `"left"`（省略時）か `"right"` |
| `popover` | `placement` | `Text` | 出す位置（[位置](#placement)）。省略すると、ほかの `tile` と同じように並べる |

次の例は、ボタンの下にメニューを出します。

```kumiki fragment
slot open : Bool = false

tile MenuBtn = button(text="メニュー")
tile Menu    = box(
                 MenuBtn,
                 popover(link("設定", to="/settings")) {open: open, placement: "bottom", onClose: toggle})

reducer toggle on=ui.click(MenuBtn) do= open := not open
```

### 位置 {#placement}

`popover` の `placement` は、入れ物のどちら側に出し、どの端をそろえるかを決めます。

| `placement` | 出す側 | そろえる端 |
|---|---|---|
| `"top"`、`"bottom"` | 上、下 | 左 |
| `"top-end"`、`"bottom-end"` | 上、下 | 右 |
| `"left"`、`"right"` | 左、右 | 上 |
| `"left-end"`、`"right-end"` | 左、右 | 下 |

画面の端からはみ出すときは、入れ物の反対の端にそろえるか、反対側に出します。

### 見た目 {#look}

3 つの要素に書いたスタイルの props、`id`、`class`、`aria` は、中身を載せる面に付きます。後ろのページの暗さは変わりません。

| 要素 | 幅 | 余白 |
|---|---|---|
| `modal` | `32rem`。狭い画面では、左右に 16px ずつ空く幅 | `24px` |
| `drawer` | `20rem`。狭い画面では、画面の 85% | `24px` |
| `popover` | 中身に合わせる | `12px` |

画面より高い中身は、面の中でスクロールします。次の例は、`modal` の幅と色を変えます。

```kumiki fragment
slot asking : Bool = true

tile Sure = modal(text("元に戻せません。")) {title: "削除しますか", open: asking, w: 300, bg: "#ffeeee"}
```

### 閉じる {#closing}

閉じるのはプログラムです。ユーザーが閉じようとすると、`onClose` の `reducer` が動きます。`reducer` が `open` の値を変えなければ、開いたままです。

| ユーザーの操作 | 動くもの |
|---|---|
| Esc キーを押す | `onClose`。一番上のものだけ |
| 外側を押す | `onClose` |
| 中を押す | なし |

### フォーカス {#focus}

`modal` と `drawer` を開くと、中の最初の操作できる要素にフォーカスが移ります。[`auto-focus`](../forms/controls.md#common) を付けた要素があれば、そこに移ります。Tab キーでは、中の要素だけを移動します。閉じると、開く前の要素に戻ります。

`popover` では、開いてもフォーカスは移りません。フォーカスが中にあるときに閉じると、開く前の要素に戻ります。

## 2.6.2 `tooltip` {#tooltip}

`tooltip` は、中にある操作できる要素を説明します。マウスを重ねている間と、キーボードでフォーカスしている間、`text` を表示します。Esc キーで消えます。

| props | 型 | 意味 |
|---|---|---|
| `text` | `Text` | 説明 |
| `placement` | `Text` | 出す側。`"top"`（省略時）、`"bottom"`、`"left"`、`"right"`。画面の端からはみ出すときは、反対側に出す |

読み上げでは、`text` が要素の説明になります。要素の名前は変わりません。中に操作できる要素がないとき、またはその要素が `disabled` のときは、`tooltip` そのものにフォーカスが移ります。名前のないアイコンや画像を囲むと、`text` がその名前になります。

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
