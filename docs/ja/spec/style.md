# スタイル・レイアウト・テーマ

tile がどう見た目を得るか。CSS は書かない — その理由が [§4.1](#_4-1-方針)、アプリが参照するデザイントークンが [§4.2](#_4-2-design-tokens)、tile が受け取るレイアウト props が [§4.4](#_4-4-レイアウト) にある。

## 4.1 方針

Kumiki は **CSS を直接書かせない**。CSS のカスケード・特異度・継承は AI にとって最大の隠れた依存源で、Kumiki の「副作用静的追跡」原則と相反する。

代わりに：

1. **デザイントークン** をテーマで宣言
2. **意味タグ** にトークンを参照させる
3. **レイアウトはタイルプリミティブ**（`row` / `column` / `grid`）の props で表現
4. **どうしても必要なときだけ** `class` / `style` props で素通し

**何が勝つか。** tile の見た目は次の 4 つで決まり、後のものほど優先される。

1. ランタイムの既定値（`card` の余白など）
2. 有効な theme
3. アプリが置かれたページの CSS（`class` はこのためにある）
4. tile の装飾 props（`pad`・`bg`・`style`・状態ブロック）

最初の 2 つはカスケードレイヤー `kumiki` の中の規則で、ランタイムはこのレイヤーをほかのどのレイヤーよりも前に置く。したがってページの規則は、クラス 1 つでも要素セレクタでも、そのシートがどこにあっても、これらに勝つ。Tailwind のユーティリティのように、それ自体がレイヤーの中にある規則も同じである。リセット CSS も例外ではなく、すべての `button` の背景を消すリセットは theme の背景も消す。theme がページそのものに与える背景・文字色・フォント（[§4.3](#_4-3-トークン参照)）は `<body>` に直接書かれ、ページの規則に勝つ。

これで普通の SPA に必要な見た目はカバーできる。再利用可能で任意のアニメーションは [`motion` 定義](#_4-9-1-the-motion-definition) が提供する。

---

## 4.2 デザイントークン {#_4-2-design-tokens}

`theme` 定義で宣言する：

```kumiki fragment
theme DefaultTheme = {
    colors: {
        bg:        "#ffffff",
        fg:        "#1a1a1a",
        muted:     "#666666",
        primary:   "#0070f3",
        success:   "#0a7c2f",
        warning:   "#b07c00",
        danger:    "#c4222a",
        surface:   "#f7f7f7",
        border:    "#e0e0e0"
    },
    spacing: {
        xs: "4px",  sm: "8px",  md: "16px",
        lg: "24px", xl: "40px", xxl: "64px"
    },
    radius: {
        none: "0",   sm: "4px",   md: "8px",
        lg: "16px",  pill: "999px"
    },
    typography: {
        family: "system-ui, sans-serif",
        size: {
            xs: "12px", sm: "14px", md: "16px",
            lg: "20px", xl: "28px", xxl: "40px"
        },
        weight: {
            normal: "400", medium: "500", bold: "700"
        },
        line-height: "1.5"
    },
    shadow: {
        none: "none",
        sm:   "0 1px 2px rgba(0,0,0,0.1)",
        md:   "0 4px 8px rgba(0,0,0,0.1)",
        lg:   "0 8px 24px rgba(0,0,0,0.15)"
    },
    breakpoints: {
        sm: "640px", md: "768px", lg: "1024px", xl: "1280px"
    }
}
```

`breakpoints` の幅はビューポートの最小幅で、`px`・`rem`・`em`（`"640px"`、`"48rem"`）か、px とみなす数値（`md: 500`）で書く。それ以外の値（他の単位、入れ子のエントリ）はブレイクポイントではなく、無視される（[§4.5](#_4-5-responsive)）。

`spacing` トークンは長さ、`radius` トークンは角の半径、`typography.size` トークンはフォントサイズで、prop や `@` 参照がそれを名指すとき、数値は px とみなす（`nudge: 4`、`soft: 4`、`fine: 11`）。`pad`・`pad-x`・`pad-y`・`gap`・`gap-x`・`gap-y` は spacing トークンの名前を、`radius` は radius トークンの名前を、`size` はフォントサイズのトークンの名前を解決し（[§4.3.1](#_4-3-1-shorthand-properties)）、`style` ブロックはどれも `@spacing.<key>`・`@radius.<key>`・`@typography.size.<key>` として読む（[§4.3](#_4-3-トークン参照)）。この 3 つのセクションの数値と、文字列でなく数値のまま書いたブレイクポイントの幅は 0 以上である：`flush: 0` はパディング無し、`square: 0` は角を丸めず、`md: 0` はあらゆる幅で一致する。負の長さはトークンではなく、タイル自身の `style` ブロックに書く（`style: {margin-top: -4}`）：ブラウザは `padding: -4px`・`border-radius: -4px`・`font-size: -4px` を捨てるので、`pad`・`gap`・`radius`・`size` で使えばそれは捨てられることになる。負の幅はブレイクポイントではないが、それでもそのキーでは既定値に取って代わるので、`md: -500` は theme から `md` そのものを無くす。いずれも [E0239](./errors.md#e0239-negative-theme-length) で、その数値の位置で報告される。

`typography.weight` トークンはフォントの太さで、`weight` が名前で解決する。ここの数値は長さではなく太さそのものである（`heavy: 900`）。

**theme だけで塗られるもの。** 次のキーは、それを名指しする prop がなくても表示に現れる。

| キー | 使うもの | theme が省いたとき |
|---|---|---|
| `colors.bg`、`colors.fg` | ページ。`fg` は各コントロールと `modal`・`drawer`・`popover` の文字にも使う | ページは元のまま。コントロールの文字は、`surface` の上で読める方の濃い色か白 |
| `colors.surface` | `card`、コントロール（`button`・`input`・`textarea`・`select`）、`modal`・`drawer`・`popover` のパネルの背景 | theme に `fg` もあり、`bg` が不透明な 1 色なら `bg`。それ以外は白。`fg` が白の上で読めないほど明るければ黒に近い色 |
| `colors.border` | `card` とコントロールの枠線、`divider` | 薄くした `fg` |
| `colors.primary` | `link`、コントロールのフォーカス枠 | 組み込みの青。`link` では `bg` と `surface` の両方に対してコントラスト比 4.5:1 を持つ濃さを選ぶ |
| `colors.danger` | `error` | 組み込みの赤。濃さの選び方は同じ |
| `typography.family`、`typography.size.md`、`typography.line-height` | ページ | ページは元のまま |
| `typography.size.xl`、`radius.md`、`radius.sm`、`shadow.sm` | 順に `heading`、`button`、その他のコントロール、`card` | 組み込みのトークン |

したがって `{bg: …, fg: …}` だけで 1 つの theme になる。どの組み込み tile も、その 2 色の組と同じだけ読みやすい。濃さは、16 進・`rgb(…)`・`white`・`black` で書かれた色から計算する。`bg` や `surface` がそれ以外の書き方のとき、または読める濃さがないとき、`link` と `error` は `fg` になり、`link` には下線が付く。

`placeholder` はコントロールの文字を薄くしたもので、薄くすると読めないときは斜体になる。`modal`・`drawer`・`popover` のパネルは、どの theme でも不透明になる。`surface` が半透明やグラデーションのときは、白か黒に近い色の上に塗る。日付欄のカレンダーボタンのようにブラウザ自身が描く部分は、暗いページ用か明るいページ用かに合わせる（`color-scheme`）。ページでは `bg`、コントロール・`card`・パネルでは `surface` で決まる。

### 4.2.1 構文

```
theme-def ::= 'theme' identifier '=' '{' theme-section (',' theme-section)* '}'
theme-section ::= identifier ':' '{' theme-entry (',' theme-entry)* '}'
theme-entry ::= identifier ':' (string | int | float | '{' theme-entry (',' theme-entry)* '}')
```

`int` と `float` は [§1.2](./language.md#_1-2-字句) の数値リテラルで、符号を含む（`-4`）。

`theme` は型 `Theme` の単一値。複数 theme を定義してダーク/ライトを切り替えられる。

### 4.2.2 app への適用

```kumiki fragment
app TodoApp
    caps   = []
    routes = {"/" -> Home, "/404" -> NotFound}
    init   = []
    theme  = DefaultTheme
```

---

## 4.3 トークン参照

tile prop の中でトークンを参照する場合、`@` 接頭辞を使う：

```kumiki fragment
tile Card = box(
              column(
                heading("Title"),
                text("body"))) {
              style: {
                background: @colors.surface,
                padding:    @spacing.md,
                radius:     @radius.md,
                shadow:     @shadow.sm
              }
            }
```

`@colors.surface` は theme から解決される。テーマ切り替え時に自動で再描画される。有効な theme が省いたキーは、対応する短縮プロパティ（[§4.3.1](#_4-3-1-shorthand-properties)）と同じ組み込みの既定値を取る：`@radius.md` は `radius: "md"` と、`@shadow.sm` は `shadow: "sm"` と同じに解決され、`@spacing` は `pad`、`@colors` は `bg`、`@typography.size` は `size`、`@typography.weight` は `weight` と同様である。`colors.bg`・`colors.fg`・`typography.family`・`typography.size.md`・`typography.line-height` はページそのものを装飾するもので（[1 ページに複数のアプリがあるときはそのうち 1 つの値](./runtime.md#_10-9-1-web-component-embedding-definekumikielement)）、有効な theme が省いたものは theme がないときのページのままになる。theme の表示が、その前に有効だった theme に左右されることはない。

### 4.3.1 短縮プロパティ {#_4-3-1-shorthand-properties}

頻出のスタイル props は **共通 props** として提供され、`@` を書かなくても解決される：

| prop | 型 | 例 |
|---|---|---|
| `bg` | color token name | `bg: "surface"` → `@colors.surface` |
| `color` | color token name | `color: "muted"` |
| `pad` | spacing token name | `pad: "md"` |
| `pad-x`, `pad-y` | spacing token name | `pad-x: "lg"` |
| `gap` | spacing token name | `gap: "sm"` |
| `radius` | radius token name | `radius: "md"` |
| `shadow` | shadow token name | `shadow: "sm"` |
| `size` | typography.size token name | `size: "lg"` |
| `weight` | typography.weight token name | `weight: "bold"` |

```kumiki fragment
tile Card = box(
              column(
                heading("Title") {size: "lg", weight: "bold"},
                text("body") {color: "muted"})) {
              bg: "surface",
              pad: "md",
              radius: "md",
              shadow: "sm",
              gap: "sm"
            }
```

これにより、AI が書く UI のトークン消費が大幅に減る。

`weight` には組み込みの `normal`・`medium`・`bold` がある。`text` の `bold: true` は `weight: "bold"` と同じで、theme が `bold` を定めていればその値になる。`weight` を並べて書けばそちらが優先される。`italic: true` は斜体にする。

トークンの名前でない値は CSS としてそのまま渡るので、`bg: "#fff"` も `color: "teal"` も色であり、`weight: "650"` も `weight: 650` もフォントの太さである。`bg: "primry"` のようにどちらでもない単語はブラウザが捨て、`check` が警告する（[W0224](./errors.md#w0224-unknown-style-token-warning)）。そのときプロパティは prop を書かなかったのと同じになり、前の描画で読める値だった場合も変わらない。サーバーが描画するページは、計算で得た `"400; position: fixed"` のように 1 つのプロパティの値に収まらない値を書き出さない。マウント時にブラウザが拒否するのと同じである。

---

## 4.4 レイアウト

レイアウトは CSS ではなく **タイルの構造**で表現する。

### 4.4.1 row / column

```kumiki snippet
row(A, B, C) {gap: "md", align: "center", justify: "between"}
column(A, B, C) {gap: "sm", align: "stretch"}
```

| prop | 値 |
|---|---|
| `gap` | spacing token name |
| `align` | 並びと直交する向きの位置。`center` などの[決まった語](./stdlib.md#_2-3-11-prop-types)か、CSS の `align-items` の値 |
| `justify` | 並びの向きの配分。`between` などの[決まった語](./stdlib.md#_2-3-11-prop-types)か、CSS の `justify-content` の値 |
| `wrap` | `true` / `false` |

### 4.4.2 grid

```kumiki snippet
grid(A, B, C, D) {cols: 2, gap: "md"}
grid(A, B, C) {cols: [1, "auto", 1], gap: "sm"}     # 数値 or 配列
```

| prop | 値 |
|---|---|
| `cols` | 数値（等分） or `List(Text)`（CSS grid-template-columns 風） |
| `rows` | 同上 |
| `gap` | spacing token name |
| `gap-x`, `gap-y` | 個別指定 |

### 4.4.3 stack

`stack` は **vertical stack** — `column` と意味的に同等のレイアウト（子を縦並びに積む）。視覚的な「積み重ね」のニュアンスがほしい時に使う。

```kumiki snippet
stack(Card1, Card2, Card3) {gap: "md"}
```

**オーバーレイ（z 軸方向の重ね配置）.** z 軸方向に子を重ねるには `overlay` builtin を使う：

```kumiki snippet
overlay(Content, when(modalOpen, Modal())) {align: "center"}
```

`overlay(...children)` は `position: relative` のコンテナをレンダリングする。**最初の子がベース層**（通常の文書フロー）、**以降の子はオーバーレイ**としてコンテナ上に絶対配置されるため、ベース層のレイアウトをずらさない。モーダル・トースト・ドロップダウン・ツールチップの土台となる。`align` prop が重ねる子を配置する：縦方向（`top` / `bottom`、既定は中央）と横方向（`left` / `right`、既定は中央）を `-` で連結する（例：`top-left`、`bottom`、`center`〔既定〕）。認識できないトークンは `center` にフォールバックする。重ねた子がポインタを受けるのは描かれている範囲だけである。それ以外の場所のクリックはベース層に届き、コンテナ全体を覆う子（`{w: "full", h: "full"}`）はベース層へのクリックを遮る。`overlay` やそれを囲むタイルの `style` に書いた `pointer-events` は、オーバーレイの子にも及ぶ。`class` で指定したものはベース層だけに及ぶ。`when(...)` でオーバーレイの子を切り替えると、ベース層を乱さずに mount/unmount される。

### 4.4.4 panel / region / scroll / fieldset

| builtin | 用途 |
|---|---|
| `panel` | グループ化ボックス。視覚的な境界 (border) や見出しを持つ |
| `region` | a11y 上の名前付き領域。スクリーンリーダー向け landmark |
| `scroll` | overflow auto なコンテナ。`h` 指定で固定高スクロール |
| `fieldset` | form 内のフィールドグループ。ブラウザ既定の枠線・パディング・マージン・最小幅をリセットした `<fieldset>` を描画する（[ランタイム §10.3.4](./runtime.md#_10-3-4-dom-レンダリングの不変条件)） |

```kumiki snippet
panel(heading("Settings"), settingsForm) {bg: "surface", pad: "md"}
region(navList) {role: "navigation", aria-label: "Main"}
scroll(longList) {h: 400}
```

### 4.4.5 divider

区切り線（`<hr>`）：

```kumiki snippet
column(A, divider(), B)
row(A, divider() {orientation: "vertical"}, B)
```

`orientation` は `horizontal`（既定）または `vertical` を取る。水平の線は入れ物の幅いっぱい（`row` の中では隣の tile が残した幅いっぱい）に、垂直の線は入っている行の高さいっぱいに伸び、そこの `align` には左右されない。`w` を持つ線は `align` に従って置かれる。線は 1px で theme の `border` の色を取り、`color` prop で変えられる。

### 4.4.6 box

汎用コンテナ。pad/bg/radius/shadow などで装飾する：

```kumiki snippet
box(content) {
    pad: "lg",
    bg: "primary",
    color: "bg",
    radius: "md"
}
```

### 4.4.7 サイズ {#_4-4-7-sizing}

| prop | 意味 |
|---|---|
| `w` | width。`"full"`（包含ボックス全体）/ 数値（px）/ 任意の CSS 長さ |
| `h` | height |
| `min-w`, `min-h`, `max-w`, `max-h` | min/max |
| `aspect` | `"1/1"` / `"16/9"` 等 |

どれも内容だけでなく、余白（padding）と枠線を含めた tile の大きさである。`{w: 200, pad: "lg"}` は 200px 幅になり、`{w: "full", pad: "lg"}` は入れ物と同じ幅になる。margin は含まない。別の測り方にしたいときは、tile の `class` で `box-sizing: content-box` を指定できる。

`pad` / `gap` / `radius` / `shadow` と違い、これらはトークン名ではない——テーマに幅のスケールは存在せず、ここでの `"sm"` は中身のない名前になる。数値は px、それ以外は CSS としてそのまま渡る（`"auto"`、`"50vh"`、`"32rem"`）。唯一の略記が `"full"` である。

```kumiki snippet
image(src=url) {w: "full", max-w: 600, aspect: "16/9"}
```

---

## 4.5 レスポンシブ {#_4-5-responsive}

スタイル props はオブジェクトでブレイクポイント分岐できる：

```kumiki snippet
column(A, B, C) {
    gap: {base: "sm", md: "md", lg: "lg"},
    pad: {base: "md", lg: "xl"}
}

grid(A, B, C, D) {
    cols: {base: 1, md: 2, lg: 4}
}
```

キーは `base` + theme.breakpoints のキー（`sm`, `md`, `lg`, `xl`）。それ以外のキーの値は使われない。プログラムのどの theme にもないキーは [W0235](./errors.md#w0235-unknown-breakpoint-warning) になる。

すべての短縮プロパティ（[§4.3.1](#_4-3-1-shorthand-properties)）が、このオブジェクトを取れる。`strike`・`bold`・`italic`、コンテナの props（[§4.4.1](#_4-4-1-row-column)）、`grid` の `cols` と `rows`、サイズの props（[§4.4.7](#_4-4-7-sizing)）、`scroll` の `max-height` も同じで、tile に直接書いても、状態のブロック（[§4.7](#_4-7-状態スタイル-hover-focus-etc)）の中に書いてもよい。それ以外は 1 つの値を取る。CSS である `style` の各項目と、要素のスタイルではなく tile 自身が読む prop、つまり `icon` と `spinner` の `size`、`overlay` の `align` である。そこに書くと [E0201](./errors.md#e0201-type-mismatch) になる。

ブレイクポイントは**有効な theme のもの**である：その `breakpoints` を、省かれたキーについては [§4.2](#_4-2-design-tokens) の既定値（`sm` 640px、`md` 768px、`lg` 1024px、`xl` 1280px）の上に重ねる。したがって theme は `md` を動かすことも、独自のキー（`wide: "1800px"`）を加えることもできる。マップは、ビューポートが最小幅に達しているブレイクポイントのうち最も広いものの値に解決され、どれにも達しなければ `base` になる。grid の `cols` と `rows` も `gap` / `pad` と同じようにマップを取る。ブレイクポイントは px での大きさの広い順に試され、`rem` と `em` は 1 つあたり 16px（メディアクエリが解決に使う初期フォントサイズ）として数える。したがって theme は単位を混ぜてよい（`md: "48rem"` は `sm: "640px"` より上になる）。ブラウザのフォントを大きくしている読み手は `rem` の幅に達するのが遅くなるが、順序は変わらない。[§4.2](#_4-2-design-tokens) が認めない幅は順序から外される。

値は、ウィンドウのリサイズや端末の回転に、描画し直さなくても追従する。マップを持つ tile のスタイルはインラインではなく、変わり目の幅ごとの規則として `@media` の中に書かれるからである。サーバーが送るページもこの規則を持つので、スクリプトが動く前から、開いたウィンドウの幅のレイアウトになる（[runtime §10.6.1](./runtime.md#_10-6-1-ssr)）。どの幅でも同じものはインラインに残る。規則の優先順位はインラインスタイルと同じで、`class` をはじめページのどのセレクターにも勝ち、アニメーションには負ける。状態のスタイル（[§4.7](#_4-7-状態スタイル-hover-focus-etc)）はこれに勝つ。

### 4.5.1 tile を隠す {#_4-5-1-hiding-a-tile}

`hidden` は、`true` の間、tile をレイアウトからも支援技術からも外す。`Bool` か、ブレイクポイントごとに `Bool` を 1 つずつ持つマップを取る。`open` で表示を切り替える `modal`・`drawer`・`popover` を除く、すべての tile が取れる（[W0222](./errors.md#w0222-unread-prop-warning)）。

```kumiki snippet
row(Logo, Menu {hidden: {base: true, md: false}}, MenuButton {hidden: {md: true}})
```

tile はツリーに残る。描画はされ続け、要素は入力された内容を保ち、再び表示されると元のレイアウトに戻る。`overlay` の中では、それを載せたレイヤーも一緒に外れるので、ポインターは下にあるものに届く。tile をページに含めないときは `when` か `if` を使う。

動く例：[59-shown-by-width](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/59-shown-by-width.kumiki)。

---

## 4.6 ダークモード {#_4-6-dark-mode}

複数 theme を定義し、`slot theme-name` を切り替える：

```kumiki snippet
theme Light = {colors: {bg: "#fff", fg: "#000", ...}, ...}
theme Dark  = {colors: {bg: "#0a0a0a", fg: "#fff", ...}, ...}

slot themeName : Text = "Light"

reducer toggleTheme
    on=ui.click(ThemeBtn)
    do= themeName := if themeName == "Light" then "Dark" else "Light"

app App
    caps   = []
    routes = {"/" -> Home, "/404" -> NotFound}
    init   = []
    theme  = themeName        # slot を直接指す
```

`theme = themeName` のように slot を指定すると、その値が変わるたびにテーマが切り替わる。

この節に書く名前はコンパイラが解決する：宣言済みの `theme` か宣言済みの slot でなければならず、それ以外は [E0118](./errors.md#e0118-undef-theme) になる。一方、その slot が保持する**値**は検査しない。宣言された theme 名のいずれかであるべきで — 上の例もそうなっている — しかし常にそうである必要はない：`app.start` でテーマを決めるアプリ（[§4.6.1](#_4-6-1-os-設定への追従)）は、ヘルパが動かなかったことを可視化するために、どの theme も指さないセンチネルから slot を始めてよい。センチネルと綴り間違いは同じプログラムであり、区別には意図が要る。どの theme にも一致しない値は、組み込みの既定値で描画される。

### 4.6.1 OS 設定への追従

```kumiki fragment
reducer initTheme
    on=app.start
    do= themeName := if prefers-dark() then "Dark" else "Light"
```

`prefers-dark()` は組み込みヘルパ（`prefers-color-scheme: dark` を読む）。

---

## 4.7 状態スタイル（hover, focus, etc.）

状態の名前の下に書いたスタイル prop のブロックは、タイルがその状態にある間のスタイルになる：

```kumiki snippet
button(text="Save") {
    bg: "primary",
    color: "bg",
    hover: {bg: "primary-dark"},      # どのテーマも宣言していなければ警告する
    focus: {shadow: "md"},
    disabled: {bg: "muted", color: "border"}
}
```

ブロックが取るのは、短縮プロパティ（[§4.3.1](#_4-3-1-shorthand-properties)）、`strike`、レイアウトとサイズの prop（[§4.4](#_4-4-レイアウト)）、`style` ブロック、`text` ではさらに `bold` と `italic` である。どれもタイル自身に書いたときと同じく、アクティブなテーマとビューポートで解決する。タイルが同じ prop を持つときは、状態が続く間はブロックの側が勝つ。タイルの `style` のエントリに対しても同じである。`strike: false`、`weight: "normal"`、`bold: false`、`italic: false` は、同じようにタイルのものを打ち消す。`transition` のようにスタイルでない prop は報告する（[W0222](./errors.md#w0222-unread-prop-warning)）。タイルが描くものの大きさとして読む prop、つまり `icon` と `spinner` の `size` と `skeleton` の `h` も同じである。

| 状態 | 成り立つ間 | タイル |
|---|---|---|
| `hover` | ポインターがタイルの上にある | すべて |
| `active` | タイルが押されている | すべて |
| `focus` | タイル、またはタイルが描くコントロールにフォーカスがある | `button`・`input`・`textarea`・`check`・`radio`・`select`・`slider`・`switch`・`editable`・`link`・`video`・`scroll`・`details`（その summary） |
| `disabled` | コントロールが無効である。`loading` のボタンも含む | `button`・`input`・`textarea`・`check`・`radio`・`select`・`slider`・`switch`・`editable` |
| `checked` | チェックが入っている。radio なら選ばれている | `check`・`switch`・`radio` |
| `selected` | radio が選ばれている。`checked` と同じ状態を radio 自身の prop の名前で書いたもの | `radio` |

いくつかが同時に成り立つとき、同じプロパティについては `selected`・`checked`・`hover`・`focus`・`active`・`disabled` の順で後のものが勝つ。したがって、無効なボタンがポインターの下で `hover` のスタイルに戻ることはない。

`box` の `focus` のように、タイルがなりえない状態のブロックは [W0222](./errors.md#w0222-unread-prop-warning) である。user tile の呼び出し側では、その tile がルートで描画するものによって判定する。

**`disabled` と `selected` は、コントロール自身の `Bool` でもある**（[フォーム §5.3](./forms.md#_5-3-入力要素の共通-props)）。書き下した `{…}`、またはすべての分岐がそれである `if`・`match`・`let` は状態のスタイルであり、それ以外の値は `Bool` である。両者は 2 つの prop なので、1 つのコントロールが両方を持てる。`{…}` ブロックは 1 つの名前のエントリを 1 つしか持てないので（[E0008](./errors.md#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant)）、`Bool` は名前付き引数で書く：

```kumiki snippet
button(text="Save", disabled=saving) {
    bg: "primary",
    disabled: {bg: "muted"}
}
```

残りの 4 つは、レコードを返す `fn` の呼び出しのように、どんな式でブロックを与えても状態のスタイルになる。ブロックでない値は何のスタイルにもならない。builtin に書けば [E0201](./errors.md#e0201-type-mismatch) である。ただし reducer がその prop を `$el.<prop>` として読むなら、`row(…) {active: t.id == current}` のようにデータである。`check`・`switch`・`radio` の `checked` はその場合も E0201 である。そこで reducer が読むのは prop ではなく、チェックされているかどうかだからである。user tile の呼び出し側に書いたそのような値もデータであり、その tile のルートが同じ状態に持つスタイルは残る。

動く例：[57-state-styles](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/57-state-styles.kumiki)。

---

## 4.8 アイコン

`icon` 要素は名前で参照する：

```kumiki snippet
icon(name="check") {size: "md", color: "success"}
```

### 4.8.1 組み込みセット

閉じた名前集合を `@kumikijs/icons` が提供する（Heroicons v2 Solid、24×24、単一パス、fill ベース）。ツールチェイン（`@kumikijs/vite`、`kumiki` CLI、MCP サーバ）はこのパッケージを伴うので、そのために入れるものはない。ツールチェインはコンパイル済みタイルから `icon(name=<リテラル>)` 呼び出しを走査し、参照された分のパスデータだけを生成後の `App.icons` に焼き込む。アイコンを使わないアプリのバンドルコストはゼロ。

プロジェクトが `@kumikijs/icons` を自分で入れていれば、その版で描画する。そのセットを読むとパッケージのモジュールが実行されるので、ツールチェインが読むのは、`theme.icons` のどのブロックにもないアイコンをプログラムが名指すときだけである。MCP サーバは例外で、プロジェクトのモジュールを実行しないように、自分のセットでプログラムをビルドし、実行し、テストする。プロジェクトのセットを読むのは、名前を検査する `strictIcons` 付きの `kumiki_check` だけである。インストールが不完全なときのようにセットを読めなければ、`check`・`build`・Vite プラグインが理由とともに警告する（[W0228](./errors.md#w0228-icon-set-missing-warning)）。

初期セットの名前を用途別に示す：

- **状態**: `check`, `check-circle`, `x`, `x-circle`, `info`, `alert-triangle`, `alert-circle`, `help-circle`, `shield-check`, `shield-exclamation`
- **ナビゲーション**: `chevron-up`, `chevron-down`, `chevron-left`, `chevron-right`, `chevrons-left`, `chevrons-right`, `arrow-up`, `arrow-down`, `arrow-left`, `arrow-right`, `arrow-up-right`, `arrow-down-left`, `caret-up`, `caret-down`
- **アクション**: `plus`, `minus`, `edit`, `pencil`, `trash`, `save`, `copy`, `clipboard`, `search`, `filter`, `refresh`, `settings`, `more-horizontal`, `more-vertical`, `share`, `print`
- **一般**: `home`, `user`, `users`, `bell`, `calendar`, `clock`, `star`, `heart`, `bookmark`, `eye`, `eye-off`, `menu`, `sun`, `moon`
- **ファイル / リンク**: `file`, `file-text`, `folder`, `folder-open`, `download`, `upload`, `external-link`, `link`, `paperclip`, `image`
- **認証 / デバイス**: `lock`, `unlock`, `key`, `mail`, `phone`, `camera`, `microphone`, `wifi`

自動バンドルは `name` が文字列リテラルのとき（例：`icon(name="check")`）にだけ働く。動的な形（slot 参照、`if` 式、計算値）はそのまま残り、レンダリング時に `theme.icons` だけで解決される——組み込みレジストリは参照されない。未使用パスをツールチェインが刈り取れるよう、またタイポをコンパイル時のシグナルとして受け取れるよう、リテラル名を優先すること。

### 4.8.2 props

| prop | 効果 |
|---|---|
| `size: "sm" \| "md" \| "lg" \| "xl"` | 16 / 24 / 32 / 48 px のボックス。数値は px として扱う。それ以外の文字列はそのまま通す（`"1.5em"`）。既定は `1em` なので、アイコンは周囲のフォントサイズを継承する。 |
| `color: <theme-color> \| <css color>` | `theme.colors` に対して解決される。SVG は `currentColor` で塗られる。 |

### 4.8.3 カスタムアイコンと上書き — `theme.icons`

カスタム名の登録も、組み込みの上書きも `theme.icons` で行う。値は 24×24 の viewBox に置く単一の `<path>` の `d` 属性——組み込みセットと同じ規約：

```kumiki snippet
theme MyTheme = {
    ...,
    icons: {
        logo:  "M3 3h18v18H3z..."     # カスタム名
        check: "M4 12l5 5L20 6"        # 組み込みを上書き
    }
}
```

レンダリング時の解決順は `theme.icons[name]` → コンパイル時に焼き込んだ組み込み（`App.icons[name]`）→ `[name]` プレースホルダへのフォールバック。プレースホルダは未知の名前をレンダリングを壊さずに可視化するので、smoke 実行でタイポが表に出る。

### 4.8.4 strict モード {#_4-8-4-strict-mode}

フェイルソフトな `[name]` プレースホルダは AI ファーストの記述にとって正しい既定だが、厳格なパイプラインはフェイルファストな検査をオプトインできる。`kumiki check --strict-icons`（および Vite プラグインの `{ strictIcons: true }`）は、`@kumikijs/icons` にもソース中のどの `theme.icons` ブロックにも無い名前を持つリテラルの `icon(name="<x>")` を、すべて check 時の `E0704 unknown-icon` 診断に変える。動的な `icon(name=<expr>)` は検査対象外のまま——名前は check 時に解決できず、ランタイムのプレースホルダに落ちる。

---

## 4.9 アニメーション

| prop | 効果 |
|---|---|
| `transition: "fade"` | フェードインし、フェードアウトする |
| `transition: "slide-up"` | 下からスライドして現れ、逆向きに消える |
| `transition: "slide-down"` | 上からスライドして現れ、逆向きに消える |
| `transition-duration: "fast"` / `"normal"` / `"slow"` | 片道の長さ。150ms、300ms（既定）、600ms |

`transition` はどのタイルにも書ける。タイルがページに現れるときに再生され、消えるときに逆向きに再生される:

```kumiki snippet
when(dialogOpen, Dialog() {transition: "slide-up", transition-duration: "normal"})
```

`transition` を持つタイルは、`when`・`if`・`match`・`for` が描かなくなったときに退場する。再生が終わるまではページに残る:

- **プログラムからはもう消えている。** `tile.unmount` は発火済みで、reducer にイベントは届かず、入力もフォーカスも受けない。支援技術は読み飛ばし、属していたフォームはそのフィールドを持たない。
- **代わりに現れるものはすぐに配置され**、退場するタイルは元の位置で、その上に重なって再生される。代わりが無ければ、消えるまで自分の場所を占め続ける。表の行とセルは、代わりがあっても場所を占め続ける。
- **退場の途中で戻ったタイルは 1 つだけ表示され**、そのとき見えていた状態から続きを再生する。
- **`for` の行は、key が指す行として退場する**（[ランタイム §10.3.10](./runtime.md#_10-3-10-安定タイル-identity)）。レコードは見分けの付く文字を何も示さないので、行に自分の key が無ければ並び順で見分けられ、どの行を消しても最後の行が退場を再生する。key を与える: `for r in rows Row(r) {key: r.id.show, transition: "fade"}`。`transition` を持つのに key の無い行は [W0227](./errors.md#w0227-transition-without-key-warning) になる。
- **`if` と `match` の分岐は**、どれかが `transition` を持つと、同じ組み込みタイルどうしでも別々のタイルになる。`Panel` の中に `transition` があれば、`if editing then Panel("Edit") else Panel("View")` では一方が退場し、もう一方が現れる。無ければ、文字だけが変わる 1 つのパネルである。
- **ルートのページも同じように退場し**、別のルートのページが現れる。

`transition` は、タイル自身のスタイルが決める見た目へ向かって現れ、その見た目から消える。`opacity: 0.5` のタイルは `0.5` までフェードインする。[`motion`](#_4-9-1-the-motion-definition) を併せ持つタイルと `spinner` では、両方のアニメーションが動く。

退場を再生するのは、消えるタイル自身だけである。その中のタイルは一緒に消える。`open=` で閉じた `modal`・`drawer`・`popover` は木に残ったままその場で隠れる。退場を再生するには `when` に入れる。

`prefers-reduced-motion: reduce` のとき、および `kumiki run` や `kumiki smoke` が使うようなアニメーションの無い DOM では、何も再生せずにすぐ消える。

### 4.9.1 `motion` 定義 {#_4-9-1-the-motion-definition}

再利用可能で任意（ただし閉じた文法）のアニメーション — スピナー、パルス、独自の入退場 — には **`motion`** を宣言する。これは `theme` と同格のトップレベル定義（純粋に表示用の定義で、7 つのロジックレイヤーには**含めない** — [レイヤ一覧](./language.md#_1-1-1-list-of-layers) 参照）であり、任意の tile の `motion` プロップから参照する。

```kumiki fragment
motion Spin = {
    keyframes: {from: {rotate: 0}, to: {rotate: 360}},
    duration:  "slow",        # "fast" | "normal" | "slow"、または正の Int（ミリ秒）
    easing:    "linear",      # linear | ease | ease-in | ease-out | ease-in-out
    iteration: "infinite",    # 正の Int、または "infinite"
    direction: "normal"       # normal | reverse | alternate | alternate-reverse
}

tile Loader = box(icon(name="spinner")) {motion: "Spin"}
```

- **`keyframes`**（必須）は `from` と `to` のレコードを持ち、各々は**閉じたアニメ可能プロパティ集合**上のレコード（生 CSS 無し）：

  | プロパティ | 単位 | アニメ対象 |
  |---|---|---|
  | `opacity` | 0..1 | 不透明度 |
  | `translate-x` / `translate-y` | px（数値） | 位置 |
  | `scale` | 数値 | 大きさ |
  | `rotate` | deg（数値） | 回転 |

  `translate-x`・`translate-y`・`scale`・`rotate` の値は数値リテラルなので符号を持てる（[§1.2](./language.md#_1-2-字句)）：`from: {translate-x: -24}` はタイルの静止位置より 24px 左から、`from: {rotate: -90}` は反時計回りに 1/4 回転した位置から始まる。

  1 ストップ上の複数 transform プロパティは、記述順によらず**固定順** — `translate-x` → `translate-y` → `scale` → `rotate` — で単一の `transform` に合成される（CSS `transform` は非可換なので、決定論のため順序を固定している）。未知プロパティはコンパイルエラー（**E0401**）、不正な keyframes（`from`/`to` 無し）は **E0403**。
- タイミングフィールドは任意（既定 `duration:"normal"`、`easing:"ease"`、`iteration:1`、`direction:"normal"`）。閉じた集合外の値は **E0402**。
- 未定義の motion を指す `motion: "X"` プロップは **E0107**。
- body はリテラルレコードなので、motion は **slot の読み書きや effect emit ができない** — 純粋に表示用。`when(...)` や `overlay` と合成でき、生成 keyframes はスコープされる（グローバル CSS を漏らさない、[グローバル CSS / リセット](#_4-10-global-css-reset) 参照）。`prefers-reduced-motion: reduce` で motion と上記 transition を無効化する。

繰り延べ：多段パーセンテージ keyframes、色/blur/skew プロパティ。

---

## 4.10 グローバル CSS / リセット {#_4-10-global-css-reset}

ランタイムは最小のリセットを自分で持つ。そのため、アプリの見た目は `kumiki dev` でも、ビルドでも、自前のプロジェクトがマウントしたときも同じになる：

| 対象 | 値 | 変えるもの |
|---|---|---|
| すべてのタイル | `box-sizing: border-box` | `class` |
| `page` | `padding: 24px`。別の `page` の中ではなし | `pad`：`page(…) {pad: 0}` はウィンドウの端まで届き、`h: "100vh"` を足すとスクロールなしでウィンドウを満たす |
| `heading` | `margin: 0 0 12px`。または[テーマ](#_4-2-design-tokens)が決める値 | `style` prop |
| `button`・`input`・`textarea`・`select` | 置かれた場所のフォント | `size`・`weight` |
| `button` | `padding: 6px 12px`、`cursor: pointer` | `pad` |
| アプリだけを表示するページの `<body>` | `margin: 0`、`font-family: system-ui, sans-serif` | テーマの `typography.family` |

これらはレイヤ `kumiki` の規則なので、`card` の余白や `divider` の線と同じく、テーマ・ページの CSS・props のどれもがこれに優先する（[§4.2](#_4-2-design-tokens)）。最後の行を除き、対象はタイルだけであり、アプリの外の要素には当たらない。

ページがアプリのものになるのは、アプリを `<body>`、またはその直下の要素にマウントし、マウントする時点でその隣にスクリプト・スタイル・空の `<div>` しかないときである。それ以外では、アプリは固有の見た目を持つページの一部である。そのページの余白とフォントは変わらず、アプリはそのフォントで表示される。

リセットへのアプリ側からの追加は **意図的に不可能**。

理由：グローバル CSS は AI が追跡できない暗黙依存になる。すべての装飾はタイル props で完結させる。

例外：`<head>` への meta タグ・OG 画像などは `app.meta` で宣言：

```kumiki snippet
app TodoApp
    ...
    meta = {
        title: "My Todos",
        description: "Personal todo app",
        og-image: "/og.png",
        favicon: "/favicon.ico"
    }
```

自身の `title` を持つ `page` は、表示されている間その名前を文書に付ける（[標準ライブラリ §2.3.1](./stdlib.md#_2-3-1-構造要素)）。
