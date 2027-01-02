# 11.10 テーマとアニメーション {#style}

[`theme`](../style/theme.md)、[`motion`](../style/motion.md)、[スタイルの props](../style/props.md)、[アイコン](../style/icons.md)に関するエラーです。

## E0107 `undef-motion` {#e0107}

この名前の [`motion`](../style/motion.md#motion) がありません。

```kumiki invalid E0107
motion fade-up = {duration: 300, keyframes: {from: {opacity: 0}, to: {opacity: 1}}}

tile Hero = heading("Welcome") {motion: "fadeup"}
```

**直し方**: 綴りを直すか、`motion` を定義します。

## E0110 `unknown-token-group` {#e0110}

[トークン](../style/props.md#tokens)の `@` の後ろにある、グループの名前がありません。

```kumiki invalid E0110
tile Note = card(text("Note")) {style: {border-color: @color.primary}}
```

**直し方**: `colors`、`spacing`、`radius`、`shadow`、`typography`、`breakpoints` のどれかを使います。

## E0118 `undef-theme` {#e0118}

`app` の [`theme`](../style/theme.md#switching) に書いた名前が、`theme` でも `slot` でもありません。または、`theme` の[土台](../style/theme.md#base)に書いた `theme` がありません。

```kumiki invalid E0118
theme Ocean = {colors: {primary: "#0369a1"}}

tile Home = page(text("Home"))

app Site
    theme  = Ocaen
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

**直し方**: 綴りを直すか、`theme` を定義します。

## E0239 `negative-theme-length` {#e0239}

[`theme`](../style/theme.md#syntax) の `spacing`、`radius`、`typography.size`、`breakpoints` に、負の数が書かれています。

```kumiki invalid E0239
theme Tight = {spacing: {sm: -4}}
```

**直し方**: 0 以上の数を書きます。負の余白は、要素の [`style`](../style/props.md#css) に書きます。

## E0253 `theme-cycle` {#e0253}

`theme` の[土台](../style/theme.md#base)をたどると、自分自身に戻ります。

```kumiki invalid E0253
theme Light = Dark {spacing: {md: 20}}
theme Dark  = Light {colors: {bg: "#111111"}}
```

**直し方**: 共通のトークンを、土台を持たない 1 つの `theme` に書きます。

## E0401 `motion-unknown-property` {#e0401}

キーフレームに、`opacity`、`translate-x`、`translate-y`、`scale`、`rotate` 以外のプロパティか、数値ではない値が書かれています。

```kumiki invalid E0401
motion grow = {duration: 300, keyframes: {from: {width: 0}, to: {width: 100}}}
```

**直し方**: 大きさなら `scale` のように、[使えるプロパティ](../style/motion.md#keyframes)で書きます。

## E0402 `motion-invalid-timing` {#e0402}

[`motion`](../style/motion.md#motion) に無いフィールドか、使えない値が書かれています。

```kumiki invalid E0402
motion fade = {duration: "300ms", keyframes: {from: {opacity: 0}, to: {opacity: 1}}}
```

**直し方**: | フィールド | 値 |
|---|---|
| `duration` | 1 以上の `Int`（ミリ秒）か、`fast`、`normal`、`slow` |
| `easing` | `linear`、`ease`、`ease-in`、`ease-out`、`ease-in-out` |
| `iteration` | 1 以上の `Int` か、`infinite` |
| `direction` | `normal`、`reverse`、`alternate`、`alternate-reverse` |

## E0403 `motion-malformed` {#e0403}

`motion` に `keyframes` が無いか、`keyframes` が `from` と `to` の 2 つになっていません。

```kumiki invalid E0403
motion fade = {duration: 300, keyframes: {from: {opacity: 0}}}
```

**直し方**: `keyframes: {from: {opacity: 0}, to: {opacity: 1}}` のように両方を書きます。

## E0704 `unknown-icon` {#e0704}

この名前の[アイコン](../style/icons.md#unknown)がありません。[`--strict-icons`](../tools/cli.md#check) を付けたときに報告されます。

```kumiki invalid E0704
tile Search = icon(name="serach")
```

**直し方**: 綴りを直すか、`theme` の [`icons`](../style/icons.md#custom) にアイコンを追加します。

## W0224 `unknown-style-token` {#w0224}

スタイルの props に、[トークン](../style/props.md#tokens)でも CSS の値でもない文字列が書かれています。この指定は効きません。`pad: "16"` のような、単位の無い長さもこれに当たります。CSS に無い値の、`theme` の [`color-scheme`](../style/theme.md#native) もこれに当たります。

```kumiki invalid W0224
tile Save = button(text="Save") {bg: "primry"}
```

**直し方**: 綴りを直すか、[`theme`](../style/theme.md#syntax) にトークンを追加します。px の長さは、`pad: 16` のように引用符を付けずに書きます。

## W0235 `unknown-breakpoint` {#w0235}

[画面の幅ごとの値](../style/layout.md#responsive)に、どの `theme` も定義していないキーがあります。その値は使われません。

```kumiki invalid W0235
tile Photos = grid(text("a"), text("b")) {cols: {base: 1, mdd: 2}}
```

**直し方**: キーの綴りを直すか、`theme` の [`breakpoints`](../style/theme.md#syntax) にキーを追加します。

## W0243 `themes-differ-in-tokens` {#w0243}

`app` が[切り替える](../style/theme.md#switching) `theme` の中に、ほかの `theme` にあるトークンを持たないものがあります。切り替えると、そのトークンを使う部分が組み込みの値に変わります。たとえば、ページ全体の余白や文字の大きさが変わります。

```kumiki invalid W0243
theme Light = {colors: {bg: "#ffffff"}, spacing: {md: "20px"}}
theme Dark  = {colors: {bg: "#111111"}}

slot look : Text = "Light"

tile Flip = button(text="Dark")
tile Home = page(Flip)

reducer flip on=ui.click(Flip) do= look := "Dark"

app Site
    theme  = look
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

ほかの `theme` の土台になっていて、プログラムのどの文字列にも名前がない `theme` は比べません。

**直し方**: `theme Dark = Light {colors: {bg: "#111111"}}` のように、片方をもう片方の[土台](../style/theme.md#base)にします。または、足りないトークンを書きます。`Light` を土台にした `Dark` が足したトークンは、`Light` にも書きます。

## W0227 `transition-without-key` {#w0227}

`for` の行に [`transition`](../style/motion.md#transition) があり、`key` がありません。削除した行とは別の行でアニメーションが起きることがあります。

```kumiki invalid W0227
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = []

tile Todos = column(for t in todos card(text(t.title)) {transition: "fade"})
```

**直し方**: `{key: t.id.show, transition: "fade"}` のように、行に固有の [`key`](../runtime/rendering.md#key) を書きます。

## W0228 `icon-set-missing` {#w0228}

[組み込みのアイコン](../style/icons.md#built-in)を読み込めないので、アイコンの代わりに、角括弧に入った名前が表示されます。理由はメッセージに示されます。

**直し方**: プロジェクトに `@kumikijs/icons` をインストールします。
