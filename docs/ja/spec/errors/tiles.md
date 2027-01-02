# 11.7 `tile` {#tiles}

[`tile`](../language/tiles.md)、その中の[要素](../stdlib/elements.md)、支援技術に必要な名前に関するエラーです。

## E0105 `undef-tile` {#e0105}

この名前の `tile` がありません。名前は、`tile` の中、`routes` や `sub-routes`、`error-boundary`、`tile-test` に書かれています。

```kumiki invalid E0105
tile Header = heading("Shop")
tile Home   = page(Haeder)
```

**直し方**: 綴りを直すか、`tile` を定義します。チェックボックスが `check`、`div` が `box` であるように、[HTML と名前の違う要素](../tools/fix.md#other-names)があります。`button` のような[要素](../stdlib/elements.md)は、ルートやテストの対象にできないので、`tile` に入れます。

## E0005 `tile-cycle` {#e0005}

`tile` が、直接またはほかの `tile` を通じて、自分自身を含んでいます。`error-boundary` も、含むものとして数えます。

```kumiki invalid E0005
type Node = {name: Text, children: List(Node)}

tile Branch in=Node = column(text($1.name), for n in $1.children Branch(n))
```

**直し方**: 階層ごとに `tile` を書くか、[`fn`](../language/functions.md) でデータを平らな `List` にしてから繰り返します。

## E0237 `tile-depth` {#e0237}

`tile` の入れ子が 256 段を超えています。`tile` が含むほかの `tile` の段も数えます。

**直し方**: ほかの `tile` を包むだけの `tile` を減らします。

## E0128 `value-as-child` {#e0128}

`tile` を書く場所に、値が書かれています。

```kumiki invalid E0128
slot count : Int = 0

tile Total = column("Total", text(count.show))
```

**直し方**: `text("Total")` のように、要素を使って表示します。

## E0129 `unrendered-arg` {#e0129}

要素に、表示されない引数を渡しています。

```kumiki invalid E0129
tile Save = button("Save")
```

**直し方**: `button(text="Save")` のように、[その要素](../stdlib/elements.md)が読む引数を書きます。`text`、`heading`、`code`、`markdown` が表示するのは最初の引数だけです。子を持てるのは[配置の要素](../stdlib/elements.md#layout)などです。

## E0236 `tile-as-content` {#e0236}

`text` の中の `when` のように、要素が値を受け取る場所に `tile` が書かれています。

```kumiki invalid E0236
slot saved : Bool = false

tile State = text(when(saved, text("Saved")))
```

**直し方**: `text(if saved then "Saved" else "")` のように、`if` で値を選びます。または、`tile` を `column` などに入れます。

## E0220 `boundary-fallback-input` {#e0220}

[`error-boundary`](../lifecycle/errors.md#error-boundary) に指定した `tile` の `in=` が、`PanicInfo` ではありません。または、`in=` を書かずに `$1` を読んでいます。

```kumiki invalid E0220
tile Failed in=Text = text("Error: " + $1)

tile Chart error-boundary=Failed = text("chart")
```

**直し方**: `in=PanicInfo` と書き、`$1.message` を読みます。

## E0244 `reserved-attribute` {#e0244}

属性の名前が `data-kumiki-` で始まっています。

```kumiki invalid E0244
tile Save = button(text="Save", data-kumiki-tile="save")
```

**直し方**: `data-tile` のような別の名前にします。テストで要素を見つけるには [`test-id`](../stdlib/props.md) を使います。

## W0213 `handler-on-inert-tile` {#w0213}

要素がこのイベントを起こさないので、ハンドラは決して実行されません。ハンドラごとの要素は[イベントハンドラ](../language/tiles.md#handlers)にあります。

```kumiki invalid W0213
slot opened : Bool = false

tile Card = card(text("Details"), onClick=open)

reducer open on=app.start do= opened := true
```

**直し方**: `card` の中の `button` のように、そのイベントがある要素にハンドラを書きます。

## W0222 `unread-prop` {#w0222}

要素にこの props は無く、`$el` から読む `reducer` もありません。

```kumiki invalid W0222
tile Save = button(text="Save", disable=true)
```

**直し方**: `disabled` のように綴りを直します。HTML の `tabindex` の代わりは [`tab-stop`](../lifecycle/accessibility.md#keyboard) です。要素の props は [props](../stdlib/props.md)、見た目の props は[スタイルの props](../style/props.md) にあります。

## W0234 `unknown-prop-value` {#w0234}

[決まった語](../stdlib/props.md#words)を受け取る props に、ほかの文字列が書かれています。この指定は効きません。

```kumiki invalid W0234
tile Names = column(text("Ann"), text("Bob")) {align: "centre"}
```

**直し方**: `align: "center"` のように、メッセージに示された語を使います。

## W0238 `unguarded-get` {#w0238}

`tile` が [`Option`](../stdlib/collections.md#option) か [`Result`](../stdlib/collections.md#result) の `.get` を読んでいて、値があることを確かめていません。値が無いと、ページは[パニック](../lifecycle/errors.md#panic)になります。

```kumiki invalid W0238
slot note : Option(Text) = None

tile Note = text(note.get)
```

次のどれかで囲むと、値があることを確かめたことになります。

| `.get` を囲むもの | 例 |
|---|---|
| `match` の分岐 | `match note with \| Some(_) -> text(note.get) \| None -> ()` |
| `when`、`if`、`&&`、`\|\|` の条件 | `when(note.is-some, text(note.get))` |
| 本体がそうした条件の `fn` | `when(has-note(note), text(note.get))` |
| `filter` | `for t in todos.filter($1.due.is-some) text(t.due.get.show)` |

`m.get(k)` の条件は `m.has(k)`、`xs.head` と `xs.last` の条件は `!xs.is-empty` か `xs.length > 0` です。[`route-outlet()`](../routing/nested.md) を囲む条件は、子の `tile` でも確かめたことになります。`route-outlet()` を表示していない間は、子の本体を実行しないためです。

次の `.get` は報告しません。

- [`error-boundary`](../lifecycle/errors.md#error-boundary) のある `tile` の中と、その `tile` の呼び出しに渡す値
- 初期値が `Some` か `Ok` で、`reducer` も `bind` もほかの値を書き込まない `slot`

**直し方**: 上のどれかで囲むか、`note.get-or("")` と書きます。

## W0244 `missing-file` {#w0244}

プログラムに直接書いた画像・動画・アイコンの URL に対して、[`kumiki build`](../runtime/build.md#public) が公開するファイルがありません。ページでは、画像などが表示されません。この警告は、ビルドのときだけ出ます。ほかのサイトの URL は調べません。

**直し方**: プログラムの隣の `public/` の、メッセージに示されたパスにファイルを置きます。[ベースパス](../runtime/build.md#base)を付けて公開するときは、`image(src="logo.svg", alt="ロゴ")` のように、先頭の `/` を付けずに書きます。

## E0701 `a11y-button` {#e0701}

`button` に `text` も `aria-label` もありません。E0701、E0702、E0703、E0705、E0706 は、[`--strict-a11y`](../tools/cli.md#check) を付けたときに報告されます。

```kumiki invalid E0701
slot open : Bool = true

tile CloseBtn = button(onClick=close)

reducer close on=app.start do= open := false
```

**直し方**: `text="Close"` と書きます。文字を表示しないボタンには `aria-label="Close"` と書きます。

## E0702 `a11y-image` {#e0702}

`image` に `alt` がありません。

```kumiki invalid E0702
tile Logo = image(src="/logo.png")
```

**直し方**: 画像の内容を `alt` に書きます。飾りの画像なら `alt=""` と書きます。

## E0703 `a11y-link` {#e0703}

`link` に、文字列も `aria-label` もありません。

```kumiki invalid E0703
tile HomeLink = link(to="/")
```

**直し方**: `link("Home", to="/")` のように文字列を書きます。

## E0705 `a11y-label-for` {#e0705}

`label` の `for` に書いた `id` を持つ要素がありません。

```kumiki invalid E0705
slot email : Text = ""

tile EmailField = row(label(text="Email", for="mail"), input(id="email", bind=email, aria-label="Email"))
```

**直し方**: 入力要素の `id` を書きます。`for` で繰り返すときは、`for="row-" + t.id` のように、両方を同じ式で作ります。

## E0706 `a11y-control` {#e0706}

入力要素に名前がありません。`aria-label` も、`id` を指す [`label`](../forms/controls.md#label) もありません。`placeholder` は名前になりません。

```kumiki invalid E0706
slot email : Text = ""

tile EmailField = input(type="email", bind=email, placeholder="you@example.com")
```

**直し方**: `aria-label="Email"` と書くか、`label` の `for` に要素の `id` を書きます。`check`、`radio`、`switch` には `label="…"` も書けます。
