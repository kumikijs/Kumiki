# 4.3 レイアウト {#layout}

要素の並べ方は、[構造の要素](../stdlib/elements.md)を選んで決めます。この節は、その間隔、揃え方、大きさを決める props を定義します。

| 並べ方 | 要素 |
|---|---|
| 縦に並べる | `column`、`stack`、`page`、`form` |
| 横に並べる | `row` |
| 格子に並べる | [`grid`](#grid) |
| 重ねる | [`overlay`](#overlay) |

## 4.3.1 縦と横 {#row-column}

`row` と `column` の並べ方は、スタイル `props` で決めます。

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

`align` と `justify` には、`"space-between"` のような CSS の `align-items` と `justify-content` の値も書けます。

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
