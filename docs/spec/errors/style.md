# 11.10 Themes and Motion {#style}

Errors about [`theme`](../style/theme.md), [`motion`](../style/motion.md), [style props](../style/props.md) and [icons](../style/icons.md).

## E0107 `undef-motion` {#e0107}

A [`motion`](../style/motion.md#motion) of this name does not exist.

```kumiki invalid E0107
motion fade-up = {duration: 300, keyframes: {from: {opacity: 0}, to: {opacity: 1}}}

tile Hero = heading("Welcome") {motion: "fadeup"}
```

**Fix**: Correct the spelling, or define the `motion`.

## E0110 `unknown-token-group` {#e0110}

The group of a [token](../style/props.md#tokens), the part after `@`, does not exist.

```kumiki invalid E0110
tile Note = card(text("Note")) {style: {border-color: @color.primary}}
```

**Fix**: Use one of `colors`, `spacing`, `radius`, `shadow`, `typography` and `breakpoints`.

## E0118 `undef-theme` {#e0118}

The [`theme`](../style/theme.md#switching) of the `app` is the name of neither a `theme` nor a `slot`, or a `theme` is [built on](../style/theme.md#base) one that does not exist.

```kumiki invalid E0118
theme Ocean = {colors: {primary: "#0369a1"}}

tile Home = page(text("Home"))

app Site
    theme  = Ocaen
    caps   = []
    routes = {"/" -> Home}
    init   = []
```

**Fix**: Correct the spelling, or define the `theme`.

## E0239 `negative-theme-length` {#e0239}

A `spacing`, a `radius`, a `typography.size` or a `breakpoints` of a [`theme`](../style/theme.md#syntax) is negative.

```kumiki invalid E0239
theme Tight = {spacing: {sm: -4}}
```

**Fix**: Write 0 or more. Write a negative margin in the [`style`](../style/props.md#css) of the element.

## E0253 `theme-cycle` {#e0253}

A `theme` is [built on](../style/theme.md#base) itself, or on one that is built on it.

```kumiki invalid E0253
theme Light = Dark {spacing: {md: 20}}
theme Dark  = Light {colors: {bg: "#111111"}}
```

**Fix**: Write the tokens that they share in one `theme` with no other under it.

## E0401 `motion-unknown-property` {#e0401}

A keyframe has a property other than `opacity`, `translate-x`, `translate-y`, `scale` and `rotate`, or a value that is not a number.

```kumiki invalid E0401
motion grow = {duration: 300, keyframes: {from: {width: 0}, to: {width: 100}}}
```

**Fix**: Use one of [these properties](../style/motion.md#keyframes), such as `scale` for a size.

## E0402 `motion-invalid-timing` {#e0402}

A field of a [`motion`](../style/motion.md#motion) does not exist, or has a value that it does not take.

```kumiki invalid E0402
motion fade = {duration: "300ms", keyframes: {from: {opacity: 0}, to: {opacity: 1}}}
```

**Fix**: | Field | Value |
|---|---|
| `duration` | milliseconds as an `Int` of 1 or more, or `fast`, `normal`, `slow` |
| `easing` | `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out` |
| `iteration` | an `Int` of 1 or more, or `infinite` |
| `direction` | `normal`, `reverse`, `alternate`, `alternate-reverse` |

## E0403 `motion-malformed` {#e0403}

A `motion` has no `keyframes`, or its `keyframes` are not exactly `from` and `to`.

```kumiki invalid E0403
motion fade = {duration: 300, keyframes: {from: {opacity: 0}}}
```

**Fix**: Write both: `keyframes: {from: {opacity: 0}, to: {opacity: 1}}`.

## E0704 `unknown-icon` {#e0704}

An [icon](../style/icons.md#unknown) of this name does not exist. It is reported with [`--strict-icons`](../tools/cli.md#check).

```kumiki invalid E0704
tile Search = icon(name="serach")
```

**Fix**: Correct the spelling, or add the icon to the [`icons`](../style/icons.md#custom) of a `theme`.

## W0224 `unknown-style-token` {#w0224}

A style prop has a text that is neither a [token](../style/props.md#tokens) nor a CSS value, so it has no effect. A length without a unit, such as `pad: "16"`, is one. So is a [`color-scheme`](../style/theme.md#native) of a `theme` that CSS does not have.

```kumiki invalid W0224
tile Save = button(text="Save") {bg: "primry"}
```

**Fix**: Correct the spelling, or add the token to the [`theme`](../style/theme.md#syntax). Write a length in px without quotes, such as `pad: 16`.

## W0235 `unknown-breakpoint` {#w0235}

A value [for each width of the screen](../style/layout.md#responsive) has a key that no `theme` of the program defines, so the value is never used.

```kumiki invalid W0235
tile Photos = grid(text("a"), text("b")) {cols: {base: 1, mdd: 2}}
```

**Fix**: Correct the key, or add it to the [`breakpoints`](../style/theme.md#syntax) of a `theme`.

## W0243 `themes-differ-in-tokens` {#w0243}

The `app` [switches](../style/theme.md#switching) between themes, and one of them leaves out a token that another has. At the switch, what is drawn with that token changes to the built-in value, such as the spacing and the font size of the whole page.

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

A `theme` that others are built on, and whose name the program has in no text, is not compared.

**Fix**: [Build](../style/theme.md#base) the one on the other, as in `theme Dark = Light {colors: {bg: "#111111"}}`, or write the tokens. What `Dark` adds to a `Light` that it is built on is written in `Light` too.

## W0227 `transition-without-key` {#w0227}

The rows of a `for` have a [`transition`](../style/motion.md#transition) and no `key`, so the animation can play on another row than the one that is removed.

```kumiki invalid W0227
type Todo = {id: Int, title: Text}

slot todos : List(Todo) = []

tile Todos = column(for t in todos card(text(t.title)) {transition: "fade"})
```

**Fix**: Write a [`key`](../runtime/rendering.md#key) that belongs to the row: `{key: t.id.show, transition: "fade"}`.

## W0228 `icon-set-missing` {#w0228}

The [built-in icons](../style/icons.md#built-in) cannot be read, so each icon appears as its name in brackets. The message gives the reason.

**Fix**: Install `@kumikijs/icons` in the project.
