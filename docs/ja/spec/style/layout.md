# 4.3 レイアウト {#layout}

要素の並べ方は、[構造の要素](../stdlib/elements.md)を選んで決めます。この節は、その間隔、揃え方、大きさを決める props を定義します。

| 並べ方 | 要素 |
|---|---|
| 縦に並べる | `column`、`stack`、`page` |
| `gap`、`align`、`justify` のどれかを書くと、縦に並べる | `box`、`card`、`panel`、`region`、`form`、`fieldset`、`list` |
| 横に並べる | `row` |
| 格子に並べる | [`grid`](#grid) |
| 重ねる | [`overlay`](#overlay) |

## 4.3.1 縦と横 {#row-column}

`row`、`column` と、上の表のほかの要素の並べ方は、スタイル `props` で決めます。

```kumiki fragment
tile Toolbar = row(
    heading("受信箱"),
    row(button(text="更新"), button(text="削除")) {gap: "sm"}
) {justify: "between", align: "center", gap: "md", wrap: true}
```

| props | 値 | 意味 |
|---|---|---|
| `gap` | `spacing` のトークンか長さ | 子要素の間隔 |
| `align` | `"start"` `"center"` `"end"` `"stretch"` `"baseline"` | 並べる向きと直角の方向の揃え方 |
| `justify` | `"start"` `"center"` `"end"` `"between"` `"around"` `"evenly"` | 並べる向きの、余った幅の配り方 |
| `wrap` | `Bool` | `true` にすると、入りきらない子要素を折り返す。省くと、画面より広くなっても 1 行のまま |

- `align` と `justify` には、`"space-between"` のような CSS の `align-items` と `justify-content` の値も書けます。
- `wrap` を書けるのは、`row`、`column`、`stack`、`page` だけです。
- 表で `card` と同じ行にある要素は、これらの props を書かなければ、HTML と同じ並べ方になります。文字やボタンは 1 行に続けて並びます。
- これらの要素の `style` に `display` があるときや、`class` に対するページの CSS が `display` を決めるときは、縦に並べず、その並べ方になります。`display: flex` を決める CSS には、`flex-direction` も書いてください。
- ほかの要素では、これらの props は効かず、[W0222](../errors/tiles.md#w0222) になります。`modal` の中身の間隔を空けるには、中身を `column` に入れます。

### 文字を揃える {#text-align}

`text`、`heading`、`label`、`link`、`markdown`、`table-cell` の `align` は、要素の幅の中で文字を置く位置を決めます。

```kumiki fragment
tile Welcome = heading("ようこそ") {align: "center"}
tile Total   = table-row(table-cell(text("合計")), table-cell(text("42")) {align: "end"})
```

- 値は `"start"`、`"center"`、`"end"` です。`"justify"` のような CSS の `text-align` の値も書けます。
- `align` を書いた `text`、`label`、`link` は、それだけで 1 行を使います。

## 4.3.2 `grid` {#grid}

`grid` は、`cols` と `rows` で列と行を決めて、子要素を順に入れます。

```kumiki fragment
tile Cards = grid(
    card(text("売上")), card(text("来客")), card(text("在庫"))
) {cols: {base: 1, md: 3}, gap: "md"}

tile Shell = grid(
    box(text("メニュー")), box(text("本文"))
) {cols: ["240px", "1fr"], gap-x: "lg"}
```

| `cols` と `rows` の値 | 意味 |
|---|---|
| `Int` | 同じ幅の列（行）の数 |
| `List` | 列（行）ごとの幅。文字列は CSS の幅、数値は余った幅を分ける比 |
| `Text` | CSS の `grid-template-columns`（`grid-template-rows`）の値 |

`gap`、`gap-x`、`gap-y` で、間隔を決めます。数値で決めた列の幅は、中身がどれだけ広くても変わりません。

## 4.3.3 `overlay` {#overlay}

`overlay` は、1 つ目の子要素を普通に表示し、2 つ目以降をその上に重ねます。重ねた子要素は、1 つ目の大きさや位置を変えません。

```kumiki fragment
slot saving : Bool = true

tile Editor = overlay(
    column(heading("原稿"), text("本文")),
    when(saving, box(spinner()) {bg: "surface", pad: "sm"})
) {align: "top-right"}
```

| `align` | 重ねる位置 |
|---|---|
| `"center"` | 中央（省略時） |
| `"top"`、`"bottom"`、`"left"`、`"right"` | その辺の中央 |
| `"top-left"`、`"top-right"`、`"bottom-left"`、`"bottom-right"` | その角 |

- 重ねた子要素の無いところは、下の要素をクリックできます。下の操作を止めるには、`{w: "full", h: "full"}` の `box` を重ねます。
- 画面全体に出すダイアログには、[`modal`](../stdlib/overlays.md) を使います。

## 4.3.4 大きさ {#sizing}

| props | 意味 |
|---|---|
| `w`、`h` | 幅、高さ |
| `min-w`、`min-h` | 最小の幅、高さ |
| `max-w`、`max-h` | 最大の幅、高さ |
| `aspect` | 幅と高さの比。`"16/9"` など |

| 値 | 意味 |
|---|---|
| 数値 | px |
| `"full"` | 入れ物いっぱい |
| ほかの文字列 | CSS の長さ。`"50vh"`、`"32rem"`、`"auto"` など |

- 大きさは、余白と枠を含みます。
- `spacing` などのトークンは使えません。
- 要素の幅より長い単語は途中で折り返し、`code` の長い行はその枠の中でスクロールします。
- 横に並ぶものの単語は途中で折り返しません。`row`、`grid`、`table`、`w` が `"min-content"` の要素、`style` で横に並べた要素の中が当てはまります。ページの CSS で横に並べるときは、その CSS に `overflow-wrap: break-word` も書いてください。

## 4.3.5 画面の幅ごとの値 {#responsive}

props の値を `{base: …, md: …}` の形で書くと、画面の幅によって値が変わります。

```kumiki fragment
tile Menu = row(link(to="/", text="ホーム")) {hidden: {base: true, md: false}}

tile Layout = column(Menu, text("本文")) {
    pad: {base: "sm", lg: "xl"},
    gap: {base: "sm", md: "md"}
}
```

| キー | 使う幅 |
|---|---|
| `base` | どの境目より狭い幅 |
| `sm` `md` `lg` `xl` と、`theme` の [`breakpoints`](./theme.md#syntax) で足した名前 | その境目以上の幅。複数当てはまるときは、最も広い境目の値 |

ほかのキーは [W0235](../errors/style.md#w0235) です。

この書き方を使えるのは、次の props です。ほかの props に書くと [E0201](../errors/types.md#e0201) です。

- [スタイルの props](./props.md#list)。ただし `style`、アニメーションの props、`icon` と `spinner` の `size`、`overlay` の `align` を除く。
- `grid` の `cols` と `rows`、`scroll` の `max-height`、[`hidden`](../stdlib/props.md#behavior)。
