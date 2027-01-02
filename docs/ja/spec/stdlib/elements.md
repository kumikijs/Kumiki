# 2.5 組み込みの要素 {#elements}

組み込みの要素は、[`tile`](../language/tiles.md) の中で使える画面の部品です。この節は、要素の一覧と、要素ごとの props を定義します。

すべての要素は、ここに挙げるもののほかに、[共通の props](./props.md) と[スタイルの props](../style/props.md) を受け取ります。

表の「中身」は、括弧の中に名前を付けずに書けるものです（[要素の呼び出し](../language/tiles.md#call)）。

## 2.5.1 レイアウト {#layout}

ほかの `tile` を並べる要素です。中身には `tile` をいくつでも書けます。並べ方の props は[レイアウト](../style/layout.md)で定義します。

| 要素 | 並べ方・用途 | HTML |
|---|---|---|
| `page` | 1 つのページの全体。縦に並べる | `<div>` |
| `column`、`stack` | 縦に並べる。2 つは同じ | `<div>` |
| `row` | 横に並べる | `<div>` |
| `grid` | 格子に並べる | `<div>` |
| `overlay` | 1 つ目の中身の上に、2 つ目以降を重ねる | `<div>` |
| `box` | 装飾を付けるための入れ物。初めは見た目が無い | `<div>` |
| `card` | 枠と影の付いた、ページから浮き出て見える入れ物 | `<div>` |
| `panel` | 内容を枠でまとめる入れ物 | `<div>` |
| `region` | 名前を付けた区画。`aria-label` で名前を付ける | `<div>` |
| `scroll` | 中身がはみ出すとスクロールする入れ物 | `<div>` |
| `divider` | 区切り線。中身は書けない | `<hr>` |

| 要素 | props | 型 | 意味 |
|---|---|---|---|
| `divider` `overlay` を除くすべて | `as` | `Text` | `<div>` の代わりに使う HTML 要素。`"section"`、`"header"`、`"nav"`、`"main"`、`"footer"`、`"aside"`、`"article"`、`"output"`、`"div"` のどれか |
| `page` | `title`, `description`, `og-image`, `canonical` | `Text` | 表示している間の[ページの情報](#page) |
| `grid` | `cols`、`rows` | `Int`、`List`、`Text` のどれか | 列と行の分け方（[格子](../style/layout.md#grid)） |
| `overlay` | `align` | `Text` | 重ねる位置（[重ねる](../style/layout.md#overlay)） |
| `scroll` | `direction` | `Text` | スクロールする方向。`"vertical"` か `"horizontal"`。省略すると両方 |
| `scroll` | `max-height` | `Int` か `Text` | この高さを超えるとスクロールする |
| `divider` | `orientation` | `Text` | `"horizontal"`（省略時）か `"vertical"` |

### ページの情報 {#page}

`page` には、表示している間に HTML の `<head>` へ入れる情報を書けます。

| Prop | 意味 |
|---|---|
| `title` | ページのタイトル |
| `description` | ページの説明。検索結果などに表示される |
| `og-image` | SNS などで共有したときに表示する画像の URL。`https://` から書く |
| `canonical` | 同じページを複数の URL で開けるときの、正式な URL |

```kumiki fragment
type Product = {id: Text, name: Text, about: Text, photo: Text}

tile Shown in=Product = page(heading($1.name), text($1.about)) {
    title:       $1.name,
    description: $1.about,
    og-image:    $1.photo,
    canonical:   "https://shop.example/products/" + $1.id
}
```

- `slot` を使った式も書けます。`slot` が変わると、情報も変わります。
- 省略したものは、`app` の [`meta`](../language/app.md#meta) の値になります。
- `page` の中にさらに `page` があるとき（[入れ子のルート](../routing/nested.md)）は、内側の値を使います。
- リンクのプレビューを作るサービスの多くは、スクリプトを実行しません。ページごとの情報を読み取れるのは、[サーバーで描画した](../runtime/ssr.md)ページだけです。

## 2.5.2 文字 {#text}

| 要素 | 中身 | 表示するもの | HTML |
|---|---|---|---|
| `text` | 値 | 文字列 | `<span>` |
| `heading` | 値 | 見出し | `<h1>`〜`<h6>` |
| `code` | 値 | コード | `<pre><code>` |
| `markdown` | 値 | [Markdown](#markdown) | 内容による |
| `link` | 値。`text` でも書ける | [ほかのページへのリンク](../routing/navigation.md#link) | `<a>` |

`Text` でない値は、[`show`](./values.md#show) の結果を表示します。

| 要素 | props | 型 | 意味 |
|---|---|---|---|
| `text` | `bold`、`italic` | `Bool` | 太字、斜体 |
| `text` | `strike` | `Bool` | 取り消し線 |
| `heading` | `level` | `Int` | 見出しの段階。1〜6。省略すると 1 |
| `code` | `lang` | `Text` | 言語名。`data-lang` 属性になる |
| `link` | `to`、`params`、`query`、`external`、`prefetch` | — | [リンク](../routing/navigation.md#link)で定義 |

文字の大きさや色は[スタイルの props](../style/props.md)で指定します。

### `markdown` {#markdown}

`markdown` は、Markdown の文字列を表示します。次の書き方に対応します。

| 種類 | 書き方 |
|---|---|
| 段落 | 空行までの行。途中の改行はそのまま改行になる |
| 見出し | `# …` から `###### …` |
| 強調 | `*…*`、`**…**`（`_` でもよい） |
| コード | `` `…` ``、```` ``` ```` か `~~~` で囲んだ行 |
| 引用 | `> …` |
| リスト | `- …`、`* …`、`+ …`、`1. …` |
| 区切り線 | `---`、`***`、`___` |
| リンク | `[文字](URL "タイトル")`、`<https://…>` |
| 画像 | `![説明](URL)`。画像は表示せず、リンクになる |
| 記号をそのまま書く | 記号の前に `\` |

HTML タグ、表、取り消し線など、ほかの書き方は文字のまま表示します。ユーザーが書いた文字列を渡しても、スクリプトは実行されません。

## 2.5.3 画像とアイコン {#media}

中身は書けません。

| 要素 | 表示するもの | HTML |
|---|---|---|
| `image` | 画像 | `<img>` |
| `icon` | [アイコン](../style/icons.md) | `<span><svg>` |
| `video` | 動画 | `<video>` |

| 要素 | props | 型 | 意味 |
|---|---|---|---|
| `image`、`video` | `src` | `Text` | ファイルの URL（[ファイルを置く場所](../runtime/build.md#public)） |
| `image` | `alt` | `Text` | 画像の説明。飾りの画像では `""` |
| `image` | `width`、`height` | `Int` | 画像の大きさ（px）。読み込む前に場所を確保する |
| `image` | `loading` | `Text` | `"lazy"` にすると、画面に近づいてから読み込む。`"eager"` はすぐに読み込む |
| `icon` | `name` | `Text` | アイコンの名前 |
| `icon` | `size` | `Text` か `Int` | アイコンの大きさ |
| `video` | `controls` | `Bool` | 再生ボタンなどを表示する |
| `video` | `autoplay` | `Bool` | 自動で再生する |

## 2.5.4 入力 {#input}

ユーザーの操作を受け取る要素です。[入力要素](../forms/controls.md)と[フォーム](../forms/form.md)で定義します。

| 要素 | 中身 | 用途 |
|---|---|---|
| `button` | 書けない | ボタン |
| `input` | 書けない | 1 行の入力、日付、ファイルなど |
| `textarea` | 書けない | 複数行の入力 |
| `editable` | 値。`text` でも書ける | 表示と同じ見た目で編集できる文字 |
| `check`、`switch` | 書けない | オンとオフの切り替え |
| `radio` | 書けない | 複数から 1 つを選ぶ |
| `select` | 書けない | 一覧から 1 つを選ぶ |
| `slider` | 書けない | 範囲の中の数値を選ぶ |
| `form` | `tile` をいくつでも | 入力をまとめて送信する |
| `fieldset` | `tile` をいくつでも | 入力をまとめて見出しを付ける |
| `label` | 値。`text` でも書ける | 入力の名前 |
| `error` | 書けない | 入力の誤りのメッセージ |

## 2.5.5 リストと表 {#lists}

中身には `tile` をいくつでも書けます。

| 要素 | 用途 | HTML |
|---|---|---|
| `list` | 箇条書き | `<ul>`。`ordered=true` なら `<ol>` |
| `list-item` | 箇条書きの 1 項目 | `<li>` |
| `table` | 表 | `<table>`。`caption` があれば `<caption>` も付く |
| `table-head`、`table-body` | 表の見出しの行、本体の行 | `<thead>`、`<tbody>` |
| `table-row` | 表の 1 行 | `<tr>` |
| `table-cell` | 表の 1 マス | `<td>`。`table-head` の中では `<th scope="col">`、`header=true` なら `<th scope="row">` |

| 要素 | props | 型 | 意味 |
|---|---|---|---|
| `list` | `ordered` | `Bool` | `true` なら番号を付ける |
| `table` | `caption` | 何でもよい | 何の表か。表の上に出て、表の名前として読み上げられる |
| `table-cell` | `header` | `Bool` | `true` なら、その行の見出しになる。`false` なら、`table-head` の中でも見出しにならない |
| `table-cell` | `colspan`、`rowspan` | `Int` | つなげる列、行の数 |

```kumiki fragment
type Item = {name: Text, price: Int}

slot items : List(Item) = [{name: "りんご", price: 120}]

tile Prices = table(
                table-head(table-row(table-cell(text("品名")), table-cell(text("価格")))),
                table-body(for item in items
                  table-row(table-cell(text(item.name), header=true), table-cell(text(item.price)))
                    {key: item.name}),
                caption="今日の価格")
```

この表では、スクリーンリーダーが `120` と一緒に「価格」と「りんご」も読み上げます。

## 2.5.6 重ねて表示する要素 {#overlays}

[重ねて表示する要素](./overlays.md)で定義します。中身には `tile` を書けます（`toast` を除く）。

| 要素 | 用途 |
|---|---|
| `modal` | 画面の中央に出し、ほかの操作を止める |
| `drawer` | 画面の端に出し、ほかの操作を止める |
| `popover` | ほかの要素の近くに出す |
| `tooltip` | マウスを重ねるかフォーカスすると、説明が出る |
| `details` | 見出しを押すと開く |
| `toast` | 短い通知 |

## 2.5.7 状態の表示 {#feedback}

中身は書けません。

| 要素 | 用途 |
|---|---|
| `spinner` | 読み込み中を示す、回る印 |
| `progress` | 進み具合の棒 |
| `skeleton` | 読み込み中の内容の代わりに置く、灰色の枠 |

| 要素 | props | 型 | 意味 |
|---|---|---|---|
| `spinner` | `size` | `Text` | `"sm"`、`"md"`、`"lg"`、`"xl"`。省略すると周りの文字の大きさ |
| `progress` | `value` | `Float` | いまの値 |
| `progress` | `max` | `Float` | 最大の値。省略すると 1 |
| `skeleton` | `kind` | `Text` | `"box"`（省略時）、`"text"`、`"circle"` |
| `skeleton` | `h` | `Int` か `Text` | 高さ。`"circle"` では幅も同じになる |

## 2.5.8 子のルート {#outlet}

`route-outlet()` は、[入れ子のルート](../routing/nested.md)で、子のルートの `tile` を表示する場所です。
