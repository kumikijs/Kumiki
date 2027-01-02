# 4.1 `theme` {#theme}

`theme` は、色、余白、文字の大きさなどの値に名前を付けた定義です。名前を付けた値をトークンと呼びます。`tile` の props は、値の代わりにトークンの名前を書きます。

```kumiki
theme Calm = {
    colors:  {bg: "#ffffff", fg: "#1f2937", primary: "#0f766e", surface: "#f1f5f9"},
    spacing: {md: "20px"},
    radius:  {md: 12}
}

tile Home = page(
    card(heading("今日の予定"), text("会議 10:00")) {bg: "surface", pad: "md", radius: "md"})

app Planner
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = Calm
```

## 4.1.1 構文 {#syntax}

`theme` の書式は次のとおりです（[記法](../language/program.md#notation)）。

```ebnf
theme-def     ::= 'theme' identifier '=' identifier? '{' theme-section (',' theme-section)* '}'
theme-section ::= identifier ':' '{' theme-entry (',' theme-entry)* '}'
                | 'color-scheme' ':' text-literal
theme-entry   ::= identifier ':' (text-literal | number-literal | theme-section-body)
theme-section-body ::= '{' theme-entry (',' theme-entry)* '}'
```

| 分類 | トークンが表すもの | 値 | 使う props |
|---|---|---|---|
| `colors` | 色 | CSS の色 | `bg`、`color` |
| `spacing` | 余白の長さ | CSS の長さか数値（px） | `pad`、`pad-x`、`pad-y`、`gap`、`gap-x`、`gap-y` |
| `radius` | 角の丸み | CSS の長さか数値（px） | `radius` |
| `shadow` | 影 | CSS の `box-shadow` の値 | `shadow` |
| `typography.size` | 文字の大きさ | CSS の長さか数値（px） | `size` |
| `typography.weight` | 文字の太さ | CSS の `font-weight` の値 | `weight` |
| `typography.family` | 書体。1 つの値 | CSS の `font-family` の値 | ページ全体 |
| `typography.line-height` | 行の高さ。1 つの値 | CSS の `line-height` の値。`1.5` など | ページ全体 |
| `breakpoints` | 画面の幅の境目 | `px`、`rem`、`em` の長さか数値（px） | [幅ごとの値](./layout.md#responsive) |
| `color-scheme` | ブラウザーが描く部分の明るさ。値は 1 つ | `"dark"` のような、CSS の `color-scheme` の値 | [ブラウザーが描く部分](#native) |
| `icons` | 追加するアイコン | SVG のパス | [`icon`](./icons.md#custom) |
| `errors` | 入力の検証で表示する文 | 文字列 | [`error`](../forms/validation.md#messages) |

- どの分類も、どのトークンも省略できます。名前は自由に付けられ、`colors: {brand: "#e11d48"}` のように足せます。
- 長さの数値は 0 以上です（[E0239](../errors/style.md#e0239)）。
- 同じ名前を 2 回書くと [E0008](../errors/program.md#e0008) です。
- CSS に無い `color-scheme` の値を書くと [W0224](../errors/style.md#w0224) です。

## 4.1.2 組み込みのトークン {#built-in}

次のトークンは、`theme` に書かなくても使えます。`theme` に同じ名前があれば、そちらの値になります。

| 分類 | トークンと値 |
|---|---|
| `colors` | `primary` `#0063dc`、`fg` `#1a1a1a`、`muted` `#6b6b6b`、`surface` `#f7f7f7`、`danger` `#c4222a` |
| `spacing` | `xs` 4px、`sm` 8px、`md` 16px、`lg` 24px、`xl` 40px、`xxl` 64px |
| `radius` | `none` 0、`sm` 4px、`md` 8px、`lg` 16px、`pill` 999px |
| `shadow` | `none`、`sm`、`md`、`lg` |
| `typography.size` | `xs` 12px、`sm` 14px、`md` 16px、`lg` 20px、`xl` 28px、`xxl` 40px |
| `typography.weight` | `normal` 400、`medium` 500、`bold` 700 |
| `breakpoints` | `sm` 640px、`md` 768px、`lg` 1024px、`xl` 1280px |

## 4.1.3 要素の色と文字 {#painted}

次のトークンは、props に書かなくても要素の見た目に使われます。

| トークン | 使う場所 |
|---|---|
| `colors.bg` | ページの背景 |
| `colors.fg` | ページの文字、入力要素の文字 |
| `colors.surface` | `card`、`button`、入力要素、`modal`、`drawer`、`popover` の背景 |
| `colors.border` | `card`、`panel`、`button`、入力要素の枠、`divider`、オフの `switch` |
| `colors.primary` | `link` の文字、フォーカスの枠、オンの `switch` |
| `colors.danger` | `error` の文字 |
| `typography.family`、`typography.size.md`、`typography.line-height` | ページの文字 |
| `typography.size.xl`、`typography.size.lg` | レベル 1、レベル 2 の `heading` の文字の大きさ。大きさを書かなかったレベルは、1 つ上のレベルより大きくならない |
| `radius.md`、`radius.sm` | `button` の角、ほかの入力要素の角 |
| `shadow.sm` | `card` の影 |

`colors.bg` と `colors.fg` だけを書いた `theme` では、残りの色を、その 2 色の上で読める色にします。`theme` に無い文字の大きさは、[既定の見た目](#defaults)のままです。

### コントラスト {#contrast}

`theme` に書いていない色は、[WCAG](https://www.w3.org/TR/WCAG22/#contrast-minimum) が求めるコントラストを満たします。文字は 4.5 対 1、`button` と入力要素の枠は 3 対 1 です。`theme` に書いた色はそのまま使うので、同じコントラストになる色を選びます。

`bg` があって `color` の無い `button` の文字は、黒と白のうち、その `bg` の上で読みやすいほうになります。`"transparent"` のように後ろが透ける `bg`、グラデーション、`var(…)` では、`bg` が無いときの文字の色のままです。

### ブラウザーが描く部分 {#native}

スクロールバー、`check` の四角、`slider` の溝、日付のカレンダー、`select` の一覧は、ブラウザーが暗い見た目か明るい見た目で描きます。`colors.bg` が暗い `theme` では暗い見た目に、明るい `theme` では明るい見た目になります。

判断できるのは、16 進の色、`rgb(…)`、`white`、`black` です。`oklch(…)` やグラデーションのように、ほかの形の `bg` では、`color-scheme` に書きます。

```kumiki
theme Night = {
    color-scheme: "dark",
    colors: {bg: "oklch(0.2 0.04 265)", fg: "oklch(0.9 0.02 265)"}
}

tile Home = page(input(type="date", aria-label="日付"))

app Diary
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = Night
```

## 4.1.4 `theme` の指定と切り替え {#switching}

`app` の `theme` には、`theme` の名前か、`theme` の名前を持つ `slot` を書きます。`slot` を書くと、値が変わったときに見た目も切り替わります。ダークモードはこの方法で作ります。

```kumiki
theme Light = {colors: {bg: "#ffffff", fg: "#111827"}}
theme Dark  = {colors: {bg: "#0b1120", fg: "#e5e7eb"}}

slot theme-name : Text = "Light"

tile ThemeBtn = button(text="明るさを切り替える")
tile Home     = page(ThemeBtn)

reducer follow-system
    on=app.start
    do= theme-name := if prefers-dark() then "Dark" else "Light"

reducer toggle
    on=ui.click(ThemeBtn)
    do= theme-name := if theme-name == "Light" then "Dark" else "Light"

app Themed
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = theme-name
```

- [`prefers-dark()`](../stdlib/functions.md) は、ユーザーが OS で暗い配色を選んでいるときに `true` になります。
- `theme` にも `slot` にも無い名前を書くと [E0118](../errors/style.md#e0118) です。
- `slot` の値がどの `theme` の名前でもないときは、組み込みのトークンだけを使います。
- 片方の `theme` だけにあるトークンは、切り替えると組み込みの値に変わります。`slot` からその両方に切り替えられるときは、警告 [W0243](../errors/style.md#w0243) が出ます。
- 切り替わるのは要素の見た目です。要素は作り直されず、[ブラウザーが持つ状態](../runtime/rendering.md#update)も残ります。

### 別の `theme` を土台にする {#base}

`{…}` の前に別の `theme` の名前を書くと、その `theme` のトークンをすべて引き継ぎます。同じ名前のトークンは、自分で書いた値になります。

```kumiki
theme Light = {
    colors:     {bg: "#fbf7f0", fg: "#22201c", surface: "#ffffff"},
    spacing:    {md: "20px"},
    typography: {size: {md: "18px"}}
}
theme Dark = Light {colors: {bg: "#191713", fg: "#f3ece0", surface: "#26221c"}}

slot look : Text = "Light"

tile ThemeBtn = button(text="明るさを切り替える")
tile Home     = page(ThemeBtn) {pad: "md"}

reducer toggle
    on=ui.click(ThemeBtn)
    do= look := if look == "Light" then "Dark" else "Light"

app Themed
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = look
```

`Dark` の余白と文字の大きさは `Light` と同じなので、変わるのは色だけです。

- 書かなかった色も、土台の `theme` の色になります。暗い画面で変えたい色はすべて書いてください。
- 土台の `theme` も、さらに別の `theme` を土台にできます。たどって元の `theme` に戻ると [E0253](../errors/style.md#e0253) です。
- `theme` にない名前を書くと [E0118](../errors/style.md#e0118) です。

## 4.1.5 初期の見た目 {#defaults}

`theme` と props に何も書かなくても、要素には次の見た目が付きます。

| 対象 | 初期の見た目 | 変える props |
|---|---|---|
| すべての要素 | 幅と高さに、余白と枠を含む | `class` |
| `page` | 余白 24px。ほかの `page` の中では 0 | `pad` |
| `heading` | 下の余白 12px | `style` |
| `heading` | 文字の大きさは、レベル 1 から 6 の順に、周りの文字の 2、1.5、1.17、1、0.83、0.67 倍 | `size` |
| `button` と入力要素 | 周りと同じ書体 | `size`、`weight` |
| `button` | 余白は上下 6px、左右 12px | `pad` |
| `bg` のある `button` | [黒か白の文字](#contrast) | `color` |
| 無効にした `button`、`input`、`textarea`、`select` | ポインターを重ねても変わらない。`theme` があれば薄くなる | [`disabled: {…}`](./props.md#states) |
| `link` | 下線 | `style` |
| `panel` | 枠、8px の角、16px の余白 | `style`、`radius`、`pad` |
| `card` | `panel` と同じ見た目に、影と、下の余白 12px | `style`、`radius`、`pad`、`shadow` |
| `switch` | 溝とつまみ。オンのとき、つまみは溝の終わりの側にある | `class` |
| `<body>` | 余白 0、書体 `system-ui, sans-serif`。アプリだけを表示するページに限る | `typography.family` |

アプリから、ページ全体に効く CSS を足すことはできません。
