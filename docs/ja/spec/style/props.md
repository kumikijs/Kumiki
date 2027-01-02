# 4.2 スタイルの props {#style-props}

スタイルの props は、要素の見た目を変える props です。すべての要素で使えます。

```kumiki fragment
slot saving : Bool = false

tile Notice = box(
    heading("お知らせ") {size: "lg", weight: "bold"},
    text("明日は休みです") {color: "muted"},
    button(text="閉じる", disabled=saving) {
        bg: "primary", color: "surface", hover: {shadow: "md"}, disabled: {bg: "muted"}
    }
) {bg: "surface", pad: "md", radius: "md", shadow: "sm"}
```

## 4.2.1 一覧 {#list}

| props | 値 | 変えるもの |
|---|---|---|
| `bg` | `colors` のトークンか CSS の色 | 背景 |
| `color` | `colors` のトークンか CSS の色 | 文字の色 |
| `pad` | `spacing` のトークンか長さ | 内側の余白 |
| `pad-x`、`pad-y` | `spacing` のトークンか長さ | 左右、上下の内側の余白 |
| `gap` | `spacing` のトークンか長さ | 子要素の間隔 |
| `gap-x`、`gap-y` | `spacing` のトークンか長さ | 子要素の左右、上下の間隔 |
| `radius` | `radius` のトークンか長さ | 角の丸み |
| `shadow` | `shadow` のトークンか CSS の影 | 影 |
| `size` | `typography.size` のトークンか長さ | 文字の大きさ |
| `weight` | `typography.weight` のトークンか数値 | 文字の太さ |
| `strike` | `Bool` | 取り消し線 |
| `bold`、`italic` | `Bool` | 太字、斜体。`text` だけで使える |
| `align`、`justify`、`wrap` | — | [子要素の並べ方](./layout.md#row-column)。`align` は[文字の位置](./layout.md#text-align)にも使う |
| `w`、`h`、`min-w`、`max-w`、`min-h`、`max-h`、`aspect` | — | [大きさ](./layout.md#sizing) |
| `transition`、`transition-duration`、`motion` | — | [アニメーション](./motion.md) |
| `style` | レコードか `Map` | [CSS のプロパティ](#css) |

`icon` と `spinner` の `size` は、文字ではなく、その要素の大きさです。

## 4.2.2 トークンの指定 {#tokens}

props には、[`theme`](./theme.md) のトークンの名前を文字列で書きます。トークンは、`theme`、[組み込みのトークン](./theme.md#built-in)の順に探します。

- トークンの名前でない文字列は、CSS の値として使います。`bg: "#fff"`、`pad: "1rem"` などです。
- 長さの props に書いた数値は px です。`pad: 16` のように書きます。`weight` と `aspect` の数値には、単位がありません。
- どちらとしても読めない文字列には [W0224](../errors/style.md#w0224) が出ます。ブラウザはその値を無視します。
- `@分類.名前` は、トークンの値になる式です。`@colors.primary`、`@spacing.md`、`@typography.size.lg` のように書きます。無いトークンには [W0224](../errors/style.md#w0224) が出ます。
- 画面の幅ごとに変えるには、[幅ごとの値](./layout.md#responsive)を書きます。

## 4.2.3 状態ごとのスタイル {#states}

状態の名前を付けたレコードは、その状態の間だけ使うスタイルです。

| 名前 | 使うとき | 使える要素 |
|---|---|---|
| `hover` | マウスが上にある | すべて |
| `active` | 押している | すべて |
| `focus` | フォーカスがある | `button` `link` `input` `textarea` `select` `check` `radio` `switch` `slider` `editable` `video` `scroll` `details` と、[`tab-stop`](../lifecycle/accessibility.md#keyboard) を書いた要素 |
| `disabled` | 無効になっている | `button` `input` `textarea` `select` `check` `radio` `switch` `slider` `editable` |
| `checked` | チェックが付いている、選ばれている | `check` `switch` `radio` |
| `selected` | 選ばれている | `radio` |

- レコードには、[一覧](#list)の props のうち、`transition`、`transition-duration`、`motion` 以外を書けます。
- 複数の状態が重なるときは、`selected`、`checked`、`hover`、`focus`、`active`、`disabled` の順で、後のものを使います。
- その状態にならない要素に書くと [W0222](../errors/tiles.md#w0222) が出ます。
- `disabled` と `selected` には、レコードでなく `Bool` を渡すと、[要素を無効にする、選ぶ](../forms/controls.md#common)という意味になります。両方を使うときは、上の例のように、`Bool` を `( )` の中に書きます。

## 4.2.4 CSS を直接書く {#css}

`style` には、CSS のプロパティと値の組を書きます。ほかの props で書けない見た目に使います。

```kumiki fragment
tile Badge = text("新着") {
    style: {
        letter-spacing: "0.05em",
        margin-top: -4,
        border: "1px solid",
        border-color: @colors.primary
    }
}
```

- 値は文字列か数値です。`margin-top: -4` のように書いた数値は px です。`opacity`、`z-index`、`font-weight`、`line-height`、`flex` のように CSS が単位の無い数値を受け取るプロパティと、自分で決めたプロパティ（`--名前`）では、単位が付きません。
- トークンの値は、`@colors.primary` のように書きます。
- `class` には、ページの CSS で定義したクラスの名前を書きます。

## 4.2.5 優先順位 {#precedence}

同じ見た目を複数の場所で決めているときは、下のものほど優先します。

1. [初期の見た目](./theme.md#defaults)
2. `theme`
3. ページの CSS（`class` で指定したものを含む）
4. スタイルの props
