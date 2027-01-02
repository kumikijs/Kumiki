# 4.1 `theme` {#theme}

A `theme` gives names to values such as colors, spacing and font sizes. A named value is called a token. The props of a `tile` are written with the name of a token in place of a value.

```kumiki
theme Calm = {
    colors:  {bg: "#ffffff", fg: "#1f2937", primary: "#0f766e", surface: "#f1f5f9"},
    spacing: {md: "20px"},
    radius:  {md: 12}
}

tile Home = page(
    card(heading("Today"), text("Meeting at 10:00")) {bg: "surface", pad: "md", radius: "md"})

app Planner
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = Calm
```

## 4.1.1 Syntax {#syntax}

A `theme` is written in this form ([notation](../language/program.md#notation)).

```ebnf
theme-def     ::= 'theme' identifier '=' identifier? '{' theme-section (',' theme-section)* '}'
theme-section ::= identifier ':' '{' theme-entry (',' theme-entry)* '}'
                | 'color-scheme' ':' text-literal
theme-entry   ::= identifier ':' (text-literal | number-literal | theme-section-body)
theme-section-body ::= '{' theme-entry (',' theme-entry)* '}'
```

| Section | What its tokens are | Value | Props that use them |
|---|---|---|---|
| `colors` | colors | a CSS color | `bg`, `color` |
| `spacing` | lengths of space | a CSS length or a number of px | `pad`, `pad-x`, `pad-y`, `gap`, `gap-x`, `gap-y` |
| `radius` | corner radii | a CSS length or a number of px | `radius` |
| `shadow` | shadows | a value of the CSS `box-shadow` | `shadow` |
| `typography.size` | font sizes | a CSS length or a number of px | `size` |
| `typography.weight` | font weights | a value of the CSS `font-weight` | `weight` |
| `typography.family` | the font, one value | a value of the CSS `font-family` | the whole page |
| `typography.line-height` | the line height, one value | a value of the CSS `line-height`, such as `1.5` | the whole page |
| `breakpoints` | the widths of the window where values change | a length in `px`, `rem` or `em`, or a number of px | [values by width](./layout.md#responsive) |
| `color-scheme` | what the browser draws its own parts for, one value | a value of the CSS `color-scheme`, such as `"dark"` | [the parts that the browser draws](#native) |
| `icons` | icons of your own | an SVG path | [`icon`](./icons.md#custom) |
| `errors` | the messages shown for input that is not valid | a text | [`error`](../forms/validation.md#messages) |

- Every section and every token may be left out. Names are free, so `colors: {brand: "#e11d48"}` adds one.
- A number that is a length is 0 or more ([E0239](../errors/style.md#e0239)).
- Writing a name twice is [E0008](../errors/program.md#e0008).
- A `color-scheme` that CSS does not have is [W0224](../errors/style.md#w0224).

## 4.1.2 Built-in Tokens {#built-in}

These tokens exist without being written in a `theme`. A token of the same name in the `theme` takes the place of the built-in one.

| Section | Tokens and values |
|---|---|
| `colors` | `primary` `#0063dc`, `fg` `#1a1a1a`, `muted` `#6b6b6b`, `surface` `#f7f7f7`, `danger` `#c4222a` |
| `spacing` | `xs` 4px, `sm` 8px, `md` 16px, `lg` 24px, `xl` 40px, `xxl` 64px |
| `radius` | `none` 0, `sm` 4px, `md` 8px, `lg` 16px, `pill` 999px |
| `shadow` | `none`, `sm`, `md`, `lg` |
| `typography.size` | `xs` 12px, `sm` 14px, `md` 16px, `lg` 20px, `xl` 28px, `xxl` 40px |
| `typography.weight` | `normal` 400, `medium` 500, `bold` 700 |
| `breakpoints` | `sm` 640px, `md` 768px, `lg` 1024px, `xl` 1280px |

## 4.1.3 Colors and Text of Elements {#painted}

Elements use these tokens without a prop that names them.

| Token | Where it is used |
|---|---|
| `colors.bg` | the background of the page |
| `colors.fg` | the text of the page and of the input elements |
| `colors.surface` | the background of `card`, `button`, the input elements, `modal`, `drawer` and `popover` |
| `colors.border` | the border of `card`, `panel`, `button` and the input elements, `divider`, and a `switch` that is off |
| `colors.primary` | the text of a `link`, the focus outline, and a `switch` that is on |
| `colors.danger` | the text of an `error` |
| `typography.family`, `typography.size.md`, `typography.line-height` | the text of the page |
| `typography.size.xl`, `typography.size.lg` | the font size of a `heading` of level 1, and of level 2. A level that has none of its own is never larger than the one above it |
| `radius.md`, `radius.sm` | the corners of a `button`, and of the other input elements |
| `shadow.sm` | the shadow of a `card` |

With a `theme` that has only `colors.bg` and `colors.fg`, the other colors are ones that read well on those two. A font size that the `theme` leaves out stays as the [default look](#defaults) has it.

### Contrast {#contrast}

A color that the `theme` leaves out has the contrast that [WCAG](https://www.w3.org/TR/WCAG22/#contrast-minimum) asks for: 4.5 to 1 for a text, and 3 to 1 for the border of a `button` and of the input elements. The colors that a `theme` does have are used as written, so choose ones with that contrast too.

The text of a `button` that has a `bg` and no `color` is black or white, whichever reads better on that `bg`. Where something shows through the `bg`, as with `"transparent"`, and where it is a gradient or `var(…)`, the text stays as it is without one.

### Parts That the Browser Draws {#native}

The browser draws the scrollbars, the box of a `check`, the track of a `slider`, the calendar of a date and the list of a `select` in a dark look or a light one. A `theme` with a dark `colors.bg` gets the dark look, and one with a light `colors.bg` the light look.

This is told from a hex color, `rgb(…)`, `white` and `black`. With a `bg` of another form, such as `oklch(…)` or a gradient, write it as `color-scheme`.

```kumiki
theme Night = {
    color-scheme: "dark",
    colors: {bg: "oklch(0.2 0.04 265)", fg: "oklch(0.9 0.02 265)"}
}

tile Home = page(input(type="date", aria-label="Day"))

app Diary
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = Night
```

## 4.1.4 Choosing and Switching the `theme` {#switching}

`theme` of the `app` is the name of a `theme`, or a `slot` that holds the name of one. With a `slot`, the look changes when its value changes. This is how an app offers a dark mode.

```kumiki
theme Light = {colors: {bg: "#ffffff", fg: "#111827"}}
theme Dark  = {colors: {bg: "#0b1120", fg: "#e5e7eb"}}

slot theme-name : Text = "Light"

tile ThemeBtn = button(text="Switch brightness")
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

- [`prefers-dark()`](../stdlib/functions.md) is `true` when the user has chosen dark colors in the operating system.
- A name that is neither a `theme` nor a `slot` is [E0118](../errors/style.md#e0118).
- While the `slot` holds the name of no `theme`, only the built-in tokens are used.
- A token that one `theme` has and another leaves out changes to the built-in one at the switch. Where the `slot` can lead to both, this is the warning [W0243](../errors/style.md#w0243).
- A switch changes the look of the elements. The elements stay, with [what the browser holds for them](../runtime/rendering.md#update).

### A `theme` on Another {#base}

With the name of another `theme` ahead of its `{…}`, a `theme` has every token of that one, and its own in the place of those of the same name.

```kumiki
theme Light = {
    colors:     {bg: "#fbf7f0", fg: "#22201c", surface: "#ffffff"},
    spacing:    {md: "20px"},
    typography: {size: {md: "18px"}}
}
theme Dark = Light {colors: {bg: "#191713", fg: "#f3ece0", surface: "#26221c"}}

slot look : Text = "Light"

tile ThemeBtn = button(text="Switch brightness")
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

`Dark` has the spacing and the font size of `Light`, so only the colors change.

- A color that is left out is the one of the other `theme` too. Write every color that is another one on a dark page.
- The other `theme` can be built on one in turn. When that leads back to the first, it is [E0253](../errors/style.md#e0253).
- A name of no `theme` is [E0118](../errors/style.md#e0118).

## 4.1.5 Default Look {#defaults}

Elements have this look without anything in the `theme` or the props.

| What | Default look | Props that change it |
|---|---|---|
| every element | its width and height include its padding and border | `class` |
| `page` | 24px of padding, or 0 inside another `page` | `pad` |
| `heading` | a margin of 12px below | `style` |
| `heading` | 2, 1.5, 1.17, 1, 0.83 and 0.67 times the font size around it, for levels 1 to 6 | `size` |
| `button` and the input elements | the font of what is around them | `size`, `weight` |
| `button` | 6px of padding above and below, 12px at the sides | `pad` |
| `button` with a `bg` | [black or white text](#contrast) | `color` |
| `button`, `input`, `textarea` and `select` that are disabled | no change under the pointer, and dimmed under a `theme` | [`disabled: {…}`](./props.md#states) |
| `link` | underlined | `style` |
| `panel` | a border, corners of 8px and 16px of padding | `style`, `radius`, `pad` |
| `card` | the same as a `panel`, and a shadow and a margin of 12px below | `style`, `radius`, `pad`, `shadow` |
| `switch` | a track with a thumb on it, which is at the end of it when it is on | `class` |
| `<body>` | no margin and the font `system-ui, sans-serif`, on a page that shows only the app | `typography.family` |

An app cannot add CSS that applies to the whole page.
