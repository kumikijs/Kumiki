# 7.3 アクセシビリティ {#accessibility}

画面の読み上げやキーボードで操作するユーザーのために、プログラムが守る規則と、ランタイムが自動で行うことを定義します。

## 7.3.1 名前の規則 {#rules}

`kumiki check --strict-a11y` は、次の規則を検査し、守っていないとエラーにします。オプションを付けないときは検査しません。

| 対象 | 規則 | コード |
|---|---|---|
| `button` | 文字か `aria-label` を付ける | [E0701](../errors/tiles.md#e0701) |
| `image` | `alt` を付ける。飾りの画像は `alt=""` | [E0702](../errors/tiles.md#e0702) |
| `link` | 文字か `aria-label` を付ける | [E0703](../errors/tiles.md#e0703) |
| `label` | `for` に、`tile` の中にある `id` を書く | [E0705](../errors/tiles.md#e0705) |
| [入力要素](../forms/controls.md#label) | `label` か `aria-label` で名前を付ける | [E0706](../errors/tiles.md#e0706) |

```kumiki fragment
slot email : Text = ""

tile CloseBtn = button(text="×") {aria-label: "閉じる"}
tile Contact  = column(
    label(text="メール", for="email"),
    input(bind=email, type="email") {id: "email"},
    image(src="/line.png", alt=""),
    CloseBtn)
```

## 7.3.2 自動で行うこと {#automatic}

| 対象 | 動作 |
|---|---|
| キーボード | `button`、`link`、`details`、入力要素は、Tab で移動し、Enter やスペースで操作できる。タブのように、これらを組み合わせたものの操作は、[プログラムに書く](#keyboard) |
| 別のページへの[移動](../routing/navigation.md) | ページの `title` を読み上げる。タイトルが前のページと同じなら、最初の `heading` を読み上げる。次の Tab は、ページの先頭から始まる。親のページが同じ `params` のまま残るときは、[子のページ](../routing/nested.md)の先頭から始まる。両方のページにある入力要素とボタンは、フォーカスを保つ。そこからの `navigate-replace` は読み上げないので、入力のたびにページを移せる。[`auto-focus`](../forms/controls.md#auto-focus) の要素や、ページが開く `modal` があれば、フォーカスはそこに移る。クエリだけが変わるときは、どれも行わない |
| ページ内のハッシュ（`#faq`）への[移動](../routing/navigation.md#paths) | 次の Tab は、その `id` の要素から始まる。フォーカスを受け取れる要素なら、そこに移る |
| [`modal`、`drawer`](../stdlib/overlays.md) と [`confirm`](../stdlib/effects.md#confirm) | 開くとフォーカスが中に移る。Tab で外に出ない。閉じると元の要素に戻る。Escape で閉じる |
| [`confirm`](../stdlib/effects.md#confirm) | `alertdialog` になる。名前は `title`、説明は `message`。最初のフォーカスは「いいえ」のボタンにある |
| [`toast`](../stdlib/effects.md#toast)。effect と [`tile`](../stdlib/overlays.md#toast) の両方 | 表示すると読み上げる。種類が `"error"` ならすぐに、ほかは読み上げ中の内容が終わってから読む。そのための領域 `status` と `alert` が最初からページにあり、そのどちらかに文を少しの間だけ書き込む |
| [`error`](../forms/validation.md#error) | 表示すると、ほかの読み上げを止めて読み上げる |
| [`bind`](../forms/binding.md) を書いた入力要素 | [入力が終わった](../forms/validation.md#error)後、値が型の条件に合わない間は、無効な入力と読み上げる。`field` に同じ場所を書いた `error` が、その説明になる |
| [`icon`](../style/icons.md) | 読み上げない |
| [アニメーション](../style/motion.md) | OS で動きを減らす設定のときは動かさない |

## 7.3.3 プログラムに書くこと {#keyboard}

タブ、メニュー、ツリーなどは、複数の要素を組み合わせて作ります。それぞれの役割は [`role` と `aria`](../stdlib/props.md#html) で、キーボードの操作は [`ui.key`](../stdlib/events.md#keys)、[`auto-focus`](../forms/controls.md#auto-focus)、`tab-stop` で書きます。役割とキーの組み合わせは、[ARIA のパターン](https://www.w3.org/WAI/ARIA/apg/patterns/)にあります。

`tab-stop` は `Bool` です。`modal`、`drawer`、`popover` 以外のすべての要素で使えます。

| `tab-stop` | Tab キー | `auto-focus` と、押したとき |
|---|---|---|
| 書かない | `button`、`link`、`details`、入力要素だけに止まる | これらだけにフォーカスが移る |
| `true` | どの要素でも止まる | フォーカスが移る |
| `false` | 止まらない | フォーカスが移る |

次のタブでは、Tab キーは開いているタブだけに止まります。矢印キーで別のタブを選び、もう一度 Tab を押すとパネルに移ります。

```kumiki fragment
slot open   : Int  = 0
slot by-key : Bool = false

tile TabBtn in=Int = button(text=if $1 == 0 then "営業時間" else "アクセス") {
    at: $1,
    id: "tab-" + $1.show,
    role: "tab",
    aria-selected: $1 == open,
    aria-controls: "panel",
    tab-stop: $1 == open,
    auto-focus: by-key && $1 == open
}

tile Tabs  = row(TabBtn(0), TabBtn(1)) {role: "tablist", aria-label: "ご案内"}
tile Panel = box(text(if open == 0 then "9:00 から 17:00 まで" else "駅のそば")) {
    id: "panel", role: "tabpanel", aria-labelledby: "tab-" + open.show, tab-stop: true
}

reducer press on=ui.click(TabBtn) do= { open := $el.at; by-key := false }
reducer turn  on=ui.key(TabBtn, "ArrowLeft", "ArrowRight") do= { open := 1 - open; by-key := true }
```

- `by-key` は、キーでタブを選ぶと `true` になります。これで、ページを開いたときにはフォーカスを移しません。
- `tab-stop` を書いた要素では、`ui.key`、`ui.focus`、`ui.blur` が起き、[状態](../style/props.md#states)の `focus` も使えます。
- その中の入力要素や、`tab-stop` のある要素で押したキーの `ui.key` は、中の要素だけで起きます。`onKeyDown` は、両方のキーを受け取ります。
- `tab-stop: true` の要素には、画面の読み上げも止まるので、`role` と名前を付けます。
