# Style, Layout, and Theme

How a tile gets its appearance. You never write CSS: [§4.1](#_4-1-policy) says why, [§4.2](#_4-2-design-tokens) defines the design tokens an app draws from, and [§4.4](#_4-4-layout) covers the layout props tiles accept.

## 4.1 Policy

Kumiki **does not let you write CSS directly**. CSS cascade, specificity, and inheritance are the biggest source of hidden dependencies for an AI, and they conflict with Kumiki's "statically trackable side effects" principle.

Instead:

1. Declare **design tokens** in the theme
2. Have **semantic tags** reference those tokens
3. Express **layout via tile primitives** (`row` / `column` / `grid`) props
4. Pass through with `class` / `style` props **only when absolutely necessary**

**What wins.** How a tile looks is decided by four things, each over the ones before it:

1. the runtime's defaults, such as the padding of a `card`
2. the active theme
3. the CSS of the page the app is in, which a `class` is there for
4. the style props of the tile (`pad`, `bg`, `style`, a state block)

The first two are rules in the cascade layer `kumiki`, which the runtime puts before any other. So every rule of the page wins over them, a single class or an element selector, wherever its sheet stands, and also a rule that is itself in a layer, as the utilities of Tailwind are. That goes for a reset too: one that takes the background off each `button` takes the theme's. What a theme gives the page itself, its background, its text color and its font ([§4.3](#_4-3-token-references)), is written on the `<body>` and wins over the page's rules for it.

This covers the visual needs of an ordinary SPA. Reusable, arbitrary animations are provided by the [`motion` definition](#_4-9-1-the-motion-definition).

---

## 4.2 Design Tokens

Declared in a `theme` definition:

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

A `breakpoints` width is a minimum viewport width in `px`, `rem` or `em` (`"640px"`, `"48rem"`), or a bare number, which is px (`md: 500`). Anything else — another unit, a nested entry — is not a breakpoint and is ignored ([§4.5](#_4-5-responsive)).

A `spacing` token is a length, a `radius` token a corner radius and a `typography.size` token a font size, and a number is px when a prop or an `@` reference names it (`nudge: 4`, `soft: 4`, `fine: 11`). `pad`, `pad-x`, `pad-y`, `gap`, `gap-x` and `gap-y` resolve a spacing token's name, `radius` a radius token's and `size` a font size token's ([§4.3.1](#_4-3-1-shorthand-properties)), and a `style` block reads any of them as `@spacing.<key>`, `@radius.<key>` or `@typography.size.<key>` ([§4.3](#_4-3-token-references)). A number in those three sections and a bare breakpoint number are 0 or more: `flush: 0` is no padding, `square: 0` rounds nothing, and `md: 0` matches at every width. A negative length belongs in the tile's own `style` block (`style: {margin-top: -4}`), not in a token: a browser drops `padding: -4px`, `border-radius: -4px` and `font-size: -4px`, so `pad`, `gap`, `radius` and `size` would drop it. A negative width is not a breakpoint, though it still takes the default's place under its key: `md: -500` leaves the theme with no `md` at all. Each is [E0239](./errors.md#e0239-negative-theme-length), reported at the number.

A `typography.weight` token is a font weight, which `weight` resolves by name, and a number there is the weight itself, not a length (`heavy: 900`).

**What a theme paints by itself.** These keys show without a prop that names them:

| Key | What takes it | Where the theme leaves it out |
|---|---|---|
| `colors.bg`, `colors.fg` | the page, and the text of every control, `modal`, `drawer` and `popover` (`fg`) | the page keeps its own; the text of a control is dark or white, whichever reads on `surface` |
| `colors.surface` | the background of a `card`, a control (`button`, `input`, `textarea`, `select`) and the panel of a `modal`, `drawer` or `popover` | `bg`, where the theme has an `fg` as well and `bg` is one opaque color; else white, or a near black under an `fg` too light for white |
| `colors.border` | the border of a `card` and a control, a `divider` | a faint `fg` |
| `colors.primary` | a `link`, the focus outline of a control | the built-in blue, for a `link` in a shade that has a contrast of 4.5:1 with both `bg` and `surface` |
| `colors.danger` | an `error` | the built-in red, in such a shade |
| `typography.family`, `typography.size.md`, `typography.line-height` | the page | the page keeps its own |
| `typography.size.xl`, `radius.md`, `radius.sm`, `shadow.sm` | a `heading`; a `button`; the other controls; a `card` | the built-in token |

So `{bg: …, fg: …}` is a whole theme: every builtin is as legible as that pair is. A shade is reckoned from a color written in hex, as `rgb(…)`, `white` or `black`. Where `bg` or `surface` is written in another way, or no shade reads on it, the `link` and the `error` are `fg` and the `link` is underlined.

A `placeholder` is the text of the control faded, or in italics where it would not read faded. The panel of a `modal`, `drawer` or `popover` is opaque under any theme: a `surface` that is see-through or a gradient is painted over white, or over the near black. The browser draws its own parts, such as the calendar button of a date field, for a dark page or a light one (`color-scheme`): on the page by `bg`, and in a control, a `card` and a panel by `surface`.

### 4.2.1 Syntax

```
theme-def ::= 'theme' identifier '=' '{' theme-section (',' theme-section)* '}'
theme-section ::= identifier ':' '{' theme-entry (',' theme-entry)* '}'
theme-entry ::= identifier ':' (string | int | float | '{' theme-entry (',' theme-entry)* '}')
```

`int` and `float` are the number literals of [§1.2](./language.md#_1-2-lexical), sign included (`-4`).

`theme` is a single value of type `Theme`. You can define multiple themes to switch between dark/light.

### 4.2.2 Applying It to an app

```kumiki fragment
app TodoApp
    caps   = []
    routes = {"/" -> Home, "/404" -> NotFound}
    init   = []
    theme  = DefaultTheme
```

---

## 4.3 Token References

To reference a token inside a tile prop, use the `@` prefix:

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

`@colors.surface` is resolved from the theme. It is automatically re-rendered when the theme is switched. A key the active theme leaves out takes the same built-in default as the matching shorthand prop ([§4.3.1](#_4-3-1-shorthand-properties)): `@radius.md` resolves as `radius: "md"` does and `@shadow.sm` as `shadow: "sm"` does, and likewise `@spacing` as `pad`, `@colors` as `bg`, `@typography.size` as `size` and `@typography.weight` as `weight`. Of `colors.bg`, `colors.fg`, `typography.family`, `typography.size.md` and `typography.line-height`, which style the page itself ([one app's, where a page has several](./runtime.md#_10-9-1-web-component-embedding-definekumikielement)), one the active theme leaves out is as the page has it without a theme. What a theme shows never depends on the theme that was active before it.

### 4.3.1 Shorthand Properties

Frequently used style props are provided as **common props** and are resolved without writing `@`:

| prop | Type | Example |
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

This dramatically reduces token consumption in the UI an AI writes.

`weight` has a built-in `normal`, `medium` and `bold`. On a `text`, `bold: true` is `weight: "bold"`, the theme's own where it sets one, unless a `weight` is written beside it, and `italic: true` slants it.

A value that is no token's name is passed on as CSS, so `bg: "#fff"` and `color: "teal"` are colors, and `weight: "650"` or `weight: 650` is a font weight. A word that is neither, such as `bg: "primry"`, is dropped by the browser, and `check` warns of it ([W0224](./errors.md#w0224-unknown-style-token-warning)). The property is then as if the prop were not written, also where a readable value stood in the render before. A served page leaves out a value that would not stay the value of its one property, such as a computed `"400; position: fixed"`, as a browser refuses it when the page is mounted.

---

## 4.4 Layout

Layout is expressed via **tile structure**, not CSS.

### 4.4.1 row / column

```kumiki snippet
row(A, B, C) {gap: "md", align: "center", justify: "between"}
column(A, B, C) {gap: "sm", align: "stretch"}
```

| prop | Value |
|---|---|
| `gap` | spacing token name |
| `align` | where the children stand across the line: [a word](./stdlib.md#_2-3-11-prop-types) such as `center`, or a value of CSS `align-items` |
| `justify` | how they share the line: [a word](./stdlib.md#_2-3-11-prop-types) such as `between`, or a value of CSS `justify-content` |
| `wrap` | `true` / `false` |

### 4.4.2 grid

```kumiki snippet
grid(A, B, C, D) {cols: 2, gap: "md"}
grid(A, B, C) {cols: [1, "auto", 1], gap: "sm"}     # number or array
```

| prop | Value |
|---|---|
| `cols` | number (equal division) or `List(Text)` (CSS grid-template-columns style) |
| `rows` | same as above |
| `gap` | spacing token name |
| `gap-x`, `gap-y` | individual specification |

### 4.4.3 stack

`stack` is a **vertical stack** — a layout semantically equivalent to `column` (stacking children vertically). Use it when you want the visual nuance of "stacking."

```kumiki snippet
stack(Card1, Card2, Card3) {gap: "md"}
```

**Overlay (z-axis stacking).** Use the `overlay` builtin to stack children on the z-axis:

```kumiki snippet
overlay(Content, when(modalOpen, Modal())) {align: "center"}
```

`overlay(...children)` renders a `position: relative` container. The **first child is the base layer** (normal document flow); **each subsequent child is an overlay** placed absolutely over the container, so it does not shift the base layer's layout. This is the substrate for modals, toasts, dropdowns, and tooltips. The `align` prop places the overlaid children: a vertical part (`top` / `bottom`, default centered) and a horizontal part (`left` / `right`, default centered) joined with `-`, e.g. `top-left`, `bottom`, or `center` (the default). An unrecognized token falls back to `center`. An overlaid child takes the pointer only where it is drawn: clicks reach the base layer everywhere else, and a child that covers the whole container (`{w: "full", h: "full"}`) keeps them from it. A `pointer-events` in the `style` of the `overlay` or of a tile around it holds for the overlaid children too; one that a `class` sets there holds for the base layer alone. Toggling an overlay child with `when(...)` mounts/unmounts it without disturbing the base layer.

### 4.4.4 panel / region / scroll / fieldset

| builtin | Purpose |
|---|---|
| `panel` | A grouping box. Has a visual boundary (border) or heading |
| `region` | A named a11y region. A landmark for screen readers |
| `scroll` | A container with overflow auto. Specify `h` for fixed-height scrolling |
| `fieldset` | A field group within a form. Renders a `<fieldset>` with the browser's border, padding, margin and min-width reset ([Runtime §10.3.4](./runtime.md#_10-3-4-invariants-of-dom-rendering)) |

```kumiki snippet
panel(heading("Settings"), settingsForm) {bg: "surface", pad: "md"}
region(navList) {role: "navigation", aria-label: "Main"}
scroll(longList) {h: 400}
```

### 4.4.5 divider

A rule (`<hr>`). For separators:

```kumiki snippet
column(A, divider(), B)
row(A, divider() {orientation: "vertical"}, B)
```

`orientation` takes `horizontal` (the default) or `vertical`. A horizontal rule is as wide as what it is in, or as the room its neighbours leave in a `row`, and a vertical one as high as the row it is in, whatever the `align` there. One with a `w` is placed by the `align`. It is a line of 1px in the theme's `border` color, and its `color` prop gives it another.

### 4.4.6 box

A general-purpose container. Decorate it with pad/bg/radius/shadow and so on:

```kumiki snippet
box(content) {
    pad: "lg",
    bg: "primary",
    color: "bg",
    radius: "md"
}
```

### 4.4.7 Sizing

| prop | Meaning |
|---|---|
| `w` | width. `"full"` (the whole containing box) / a number (px) / any CSS length |
| `h` | height |
| `min-w`, `min-h`, `max-w`, `max-h` | min/max |
| `aspect` | `"1/1"` / `"16/9"`, etc. |

Each measures the tile with its padding and its border, not its content alone: `{w: 200, pad: "lg"}` is 200px wide, and `{w: "full", pad: "lg"}` is as wide as what the tile is in. A margin comes on top. The `class` of a tile can say `box-sizing: content-box` to have it otherwise.

Unlike `pad` / `gap` / `radius` / `shadow`, these are not token names: there is no width scale in the theme, so `"sm"` here would be a name with nothing behind it. A number is pixels and anything else is passed through as CSS (`"auto"`, `"50vh"`, `"32rem"`), with `"full"` as the one shorthand.

```kumiki snippet
image(src=url) {w: "full", max-w: 600, aspect: "16/9"}
```

---

## 4.5 Responsive

Style props can branch by breakpoint via an object:

```kumiki snippet
column(A, B, C) {
    gap: {base: "sm", md: "md", lg: "lg"},
    pad: {base: "md", lg: "xl"}
}

grid(A, B, C, D) {
    cols: {base: 1, md: 2, lg: 4}
}
```

The keys are `base` plus the keys of theme.breakpoints (`sm`, `md`, `lg`, `xl`). The value of any other is never used, and a key that no theme of the program has is [W0235](./errors.md#w0235-unknown-breakpoint-warning).

Every shorthand ([§4.3.1](#_4-3-1-shorthand-properties)) takes one, as do `strike`, `bold` and `italic`, the props of a container ([§4.4.1](#_4-4-1-row-column)), a `grid`'s `cols` and `rows`, the sizing props ([§4.4.7](#_4-4-7-sizing)) and a `scroll`'s `max-height`, on a tile and in the block of a state ([§4.7](#_4-7-state-styles-hover-focus-etc)). The other props take one value: a `style` entry, which is CSS, and what a tile reads by itself and not as the style of its element, the `size` of an `icon` or a `spinner` and the `align` of an `overlay`. A map there is [E0201](./errors.md#e0201-type-mismatch).

The breakpoints are the **active theme's**: its `breakpoints` over the [§4.2](#_4-2-design-tokens) defaults (`sm` 640px, `md` 768px, `lg` 1024px, `xl` 1280px) for any key it leaves out, so a theme can move `md` or add a key of its own (`wide: "1800px"`). A map resolves to the value of the widest breakpoint whose minimum width the viewport reaches, and to `base` below all of them. A grid's `cols` and `rows` take a map the same way as `gap` / `pad`. Breakpoints are tried widest first by their size in px, with `rem` and `em` counted at 16px each — the initial font size a media query resolves them against — so a theme can mix units (`md: "48rem"` sits above `sm: "640px"`), and a reader whose browser has a larger font reaches a `rem` width later while the order stays; a width [§4.2](#_4-2-design-tokens) does not recognise is left out of the order.

The value follows the window as it is resized or rotated, with no render: the style of a tile with a map is not inline but a rule for each width it changes at, in an `@media` query. A page from a server carries the rules, so it is laid out for its window before any script runs ([runtime §10.6.1](./runtime.md#_10-6-1-ssr)). What is the same at every width stays inline. The rules rank as an inline style does: over a `class` and any other selector of the page, and under an animation. The style of a state ([§4.7](#_4-7-state-styles-hover-focus-etc)) wins over them.

### 4.5.1 Hiding a Tile

`hidden` takes a tile out of the layout, and away from assistive technology, while it is `true`. It is a `Bool`, or a map with one for each breakpoint, and every tile takes it but `modal`, `drawer` and `popover`, whose `open` shows and hides them ([W0222](./errors.md#w0222-unread-prop-warning)).

```kumiki snippet
row(Logo, Menu {hidden: {base: true, md: false}}, MenuButton {hidden: {md: true}})
```

The tile stays in the tree: it is still rendered, its element keeps what the reader typed in it, and it is laid out as it was once it is shown again. In an `overlay` the layer that holds it goes too, so the pointer reaches what is under it. To leave a tile out of the page, use `when` or `if`.

Working example: [59-shown-by-width](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/59-shown-by-width.kumiki).

---

## 4.6 Dark Mode

Define multiple themes and switch a `slot theme-name`:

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
    theme  = themeName        # points directly at a slot
```

When you specify a slot as in `theme = themeName`, the theme switches whenever that value changes.

The name in the clause is resolved by the compiler: it must be a declared `theme` or a declared slot, and anything else is [E0118](./errors.md#e0118-undef-theme). The *value* that slot holds is not. It should be one of the declared theme names — as it is in the example above — but it does not have to be at every moment: an app that picks its theme on `app.start` ([§4.6.1](#_4-6-1-following-os-settings)) may start the slot at a sentinel that names no theme, precisely so that a helper which failed to run is visible. A sentinel and a misspelling are the same program, so telling them apart takes intent. A value that matches no theme renders with the built-in defaults.

### 4.6.1 Following OS Settings

```kumiki fragment
reducer initTheme
    on=app.start
    do= themeName := if prefers-dark() then "Dark" else "Light"
```

`prefers-dark()` is a built-in helper (it reads `prefers-color-scheme: dark`).

---

## 4.7 State Styles (hover, focus, etc.)

A block of style props under the name of a state styles the tile while it is in that state:

```kumiki snippet
button(text="Save") {
    bg: "primary",
    color: "bg",
    hover: {bg: "primary-dark"},      # warns if no theme declares the token
    focus: {shadow: "md"},
    disabled: {bg: "muted", color: "border"}
}
```

The block takes the shorthands ([§4.3.1](#_4-3-1-shorthand-properties)), `strike`, the layout and sizing props ([§4.4](#_4-4-layout)) and a `style` block, and on a `text` its `bold` and `italic`. Each is read as it is on the tile itself, by the active theme and the viewport, and one the tile also has gives way while the state holds, a `style` entry of the tile's included. `strike: false`, `weight: "normal"`, `bold: false` and `italic: false` undo what the tile has that way. A prop that is no style, such as `transition`, is reported ([W0222](./errors.md#w0222-unread-prop-warning)). So is the prop a tile reads as the size of what it draws: `size` on an `icon` or a `spinner`, `h` on a `skeleton`.

| State | Holds while | Tiles |
|---|---|---|
| `hover` | the pointer is over the tile | every tile |
| `active` | the tile is pressed | every tile |
| `focus` | the tile has the focus, or the control it draws does | `button`, `input`, `textarea`, `check`, `radio`, `select`, `slider`, `switch`, `editable`, `link`, `video`, `scroll`, `details` (its summary) |
| `disabled` | the control is disabled, as a `loading` button is | `button`, `input`, `textarea`, `check`, `radio`, `select`, `slider`, `switch`, `editable` |
| `checked` | the box is ticked, or the radio chosen | `check`, `switch`, `radio` |
| `selected` | the radio is chosen: the state `checked` is, under the name of the radio's own prop | `radio` |

Where several hold at once, the later one wins for a property they share: `selected`, `checked`, `hover`, `focus`, `active`, `disabled`. So a disabled button does not take its `hover` style back under the pointer.

A block for a state the tile cannot be in, such as `focus` on a `box`, is [W0222](./errors.md#w0222-unread-prop-warning). At a user tile's call site it is judged by what the tile renders at its root.

**`disabled` and `selected` are a control's own `Bool` as well** ([Forms §5.3](./forms.md#_5-3-common-props-for-input-elements)). A `{…}` written out, or an `if`, `match` or `let` whose every branch is one, is the state's style, and any other value is the `Bool`. They are two props, so one control takes both. A `{…}` block has one entry of a name ([E0008](./errors.md#e0008-duplicate-clause-duplicate-key-duplicate-field-duplicate-param-duplicate-variant)), so write the `Bool` as a named argument:

```kumiki snippet
button(text="Save", disabled=saving) {
    bg: "primary",
    disabled: {bg: "muted"}
}
```

The other four are the state's style whatever expression gives the block, such as a call of a `fn` that returns a record. A value that is no block styles nothing. On a builtin it is [E0201](./errors.md#e0201-type-mismatch), unless a reducer reads the prop as `$el.<prop>`: `row(…) {active: t.id == current}` is then data. `checked` on a `check`, `switch` or `radio` is E0201 either way, since a reducer reads there whether the box is ticked, not the prop. At a user tile's call site such a value is data too, and the style its root has for the state stays.

Working example: [57-state-styles](https://github.com/kumikijs/Kumiki/blob/main/packages/examples/features/57-state-styles.kumiki).

---

## 4.8 Icons

The `icon` element is referenced by name:

```kumiki snippet
icon(name="check") {size: "md", color: "success"}
```

### 4.8.1 Built-in set

A closed set of names ships in `@kumikijs/icons` (Heroicons v2 Solid, 24×24 single-path, fill-based). The toolchain — `@kumikijs/vite`, the `kumiki` CLI and the MCP server — brings the package with it, so there is nothing to install for it: it scans compiled tiles for `icon(name=<literal>)` calls and bakes only the referenced path data into the generated `App.icons`, so apps that don't use icons pay zero bundle cost.

A project that installs `@kumikijs/icons` itself is drawn with the version it has. Reading that set runs the package's module, which the toolchain does only for a program that names an icon no `theme.icons` block has. The MCP server is the exception: it builds, runs and tests a program with its own set, so that it runs no module of the project; only `kumiki_check` with `strictIcons`, which judges the names, reads the project's. Where the set cannot be read, as after an incomplete install, `check`, `build` and the Vite plugin warn with the reason ([W0228](./errors.md#w0228-icon-set-missing-warning)).

Names in the initial set, grouped by intent:

- **Status**: `check`, `check-circle`, `x`, `x-circle`, `info`, `alert-triangle`, `alert-circle`, `help-circle`, `shield-check`, `shield-exclamation`
- **Navigation**: `chevron-up`, `chevron-down`, `chevron-left`, `chevron-right`, `chevrons-left`, `chevrons-right`, `arrow-up`, `arrow-down`, `arrow-left`, `arrow-right`, `arrow-up-right`, `arrow-down-left`, `caret-up`, `caret-down`
- **Actions**: `plus`, `minus`, `edit`, `pencil`, `trash`, `save`, `copy`, `clipboard`, `search`, `filter`, `refresh`, `settings`, `more-horizontal`, `more-vertical`, `share`, `print`
- **Common**: `home`, `user`, `users`, `bell`, `calendar`, `clock`, `star`, `heart`, `bookmark`, `eye`, `eye-off`, `menu`, `sun`, `moon`
- **File / link**: `file`, `file-text`, `folder`, `folder-open`, `download`, `upload`, `external-link`, `link`, `paperclip`, `image`
- **Auth / device**: `lock`, `unlock`, `key`, `mail`, `phone`, `camera`, `microphone`, `wifi`

Auto-bundling only triggers when `name` is a string literal — e.g. `icon(name="check")`. Dynamic forms (slot reference, `if`-expression, computed value) are kept as-is and resolved at render time via `theme.icons` only; the built-in registry is not consulted for them. Prefer literal names so the toolchain can prune unused paths from the bundle and surface typos as a compile-time signal.

### 4.8.2 Props

| prop | Effect |
|---|---|
| `size: "sm" \| "md" \| "lg" \| "xl"` | 16 / 24 / 32 / 48 px box. Number is taken as px. Any other string passes through (`"1.5em"`). Defaults to `1em` so icons inherit the surrounding font size. |
| `color: <theme-color> \| <css color>` | Resolved against `theme.colors`; the SVG fills with `currentColor`. |

### 4.8.3 Custom icons & overrides — `theme.icons`

Register custom names, or override any built-in, through `theme.icons`. Each value is the `d` attribute of a single `<path>` inside a 24×24 viewBox — the same convention as the built-in set.

```kumiki snippet
theme MyTheme = {
    ...,
    icons: {
        logo:  "M3 3h18v18H3z..."     # custom name
        check: "M4 12l5 5L20 6"        # overrides the built-in
    }
}
```

Resolution order at render time: `theme.icons[name]` → compile-baked built-in (`App.icons[name]`) → fallback to a `[name]` placeholder. The placeholder keeps unknown names visible without crashing the render, which surfaces typos during smoke runs.

### 4.8.4 Strict mode

The fail-soft `[name]` placeholder is the right default for AI-first authoring, but strict pipelines can opt in to a fail-fast check. `kumiki check --strict-icons` (and the Vite plugin's `{ strictIcons: true }`) turn every literal `icon(name="<x>")` whose name is in neither `@kumikijs/icons` nor any `theme.icons` block in the source into an `E0704 unknown-icon` diagnostic at check time. Dynamic `icon(name=<expr>)` calls remain unchecked — the name is unresolvable at check time and falls through to the runtime placeholder.

---

## 4.9 Animation

| prop | Effect |
|---|---|
| `transition: "fade"` | Fades in, and out |
| `transition: "slide-up"` | Slides in from the bottom, and back out |
| `transition: "slide-down"` | Slides in from the top, and back out |
| `transition-duration: "fast"` / `"normal"` / `"slow"` | How long each way takes: 150ms, 300ms (the default) or 600ms |

Any tile takes a `transition`. It plays as the tile comes onto the page, and backwards as the tile leaves:

```kumiki snippet
when(dialogOpen, Dialog() {transition: "slide-up", transition-duration: "normal"})
```

A tile with a `transition` leaves where a `when`, an `if`, a `match` or a `for` no longer renders it. It stays on the page until it has played out:

- **It is gone to the program.** `tile.unmount` has fired, no reducer hears from it, it takes no input and no focus, assistive technology passes over it, and a form it stood in no longer has its fields.
- **What takes its place is laid out at once**, and the leaving tile plays out over it, where it was. Where nothing takes its place it keeps its room until it is gone, and so does a row or a cell of a table either way.
- **One that comes back meanwhile is there once**, and goes on from what it still showed.
- **A row of a `for` leaves as the row its key names** ([Runtime §10.3.10](./runtime.md#_10-3-10-stable-tile-identity)). Records show nothing that tells them apart, so without a key of their own the rows are known by their order, and the last one plays out whichever is removed. Give them one: `for r in rows Row(r) {key: r.id.show, transition: "fade"}`. A row with a `transition` and no such key is [W0227](./errors.md#w0227-transition-without-key-warning).
- **The branches of an `if` or a `match` are tiles of their own** once one of them has a `transition`, also where they are the same builtin. In `if editing then Panel("Edit") else Panel("View")`, with a `transition` in `Panel`, one panel leaves and the other comes in. Without one, they are a single panel whose text changes.
- **The page of a route leaves the same way**, as the page of another route comes in.

A `transition` starts from, and ends at, the look the tile's own style gives it: a tile with `opacity: 0.5` fades in to `0.5`. Beside a [`motion`](#_4-9-1-the-motion-definition), or on a `spinner`, both animations run.

Only the tile that leaves plays out: a tile inside it goes with it. A `modal`, `drawer` or `popover` that its `open=` closes stays in the tree and is hidden at once, so put it in a `when` to have it play out.

With `prefers-reduced-motion: reduce`, and in a DOM without animations such as the one `kumiki run` and `kumiki smoke` use, nothing plays and the tile leaves at once.

### 4.9.1 The `motion` definition

For reusable, arbitrary (but still closed-grammar) animations — spinners, pulses, custom enter/exit — declare a **`motion`**. It is a top-level definition, a sibling of `theme` (a purely presentational definition, **not** one of the seven logic layers — see [List of Layers](./language.md#_1-1-1-list-of-layers)). It is referenced from any tile's `motion` prop.

```kumiki fragment
motion Spin = {
    keyframes: {from: {rotate: 0}, to: {rotate: 360}},
    duration:  "slow",        # "fast" | "normal" | "slow", or a positive Int (milliseconds)
    easing:    "linear",      # linear | ease | ease-in | ease-out | ease-in-out
    iteration: "infinite",    # a positive Int, or "infinite"
    direction: "normal"       # normal | reverse | alternate | alternate-reverse
}

tile Loader = box(icon(name="spinner")) {motion: "Spin"}
```

- **`keyframes`** (required) has a `from` and a `to` record over the **closed animatable property set** (no raw CSS):

  | property | unit | animates |
  |---|---|---|
  | `opacity` | 0..1 | opacity |
  | `translate-x` / `translate-y` | px (number) | position |
  | `scale` | number | size |
  | `rotate` | deg (number) | rotation |

  A `translate-x`, `translate-y`, `scale` or `rotate` value is a number literal, so it may carry a sign ([§1.2](./language.md#_1-2-lexical)): `from: {translate-x: -24}` starts 24px left of where the tile rests, and `from: {rotate: -90}` starts a quarter turn counter-clockwise of upright.

  Multiple transform properties on one stop compose into a single `transform` in a **fixed order** — `translate-x`, `translate-y`, `scale`, `rotate` — regardless of the order you write them (CSS `transform` is not commutative, so the order is fixed for determinism). An unknown property is a compile error (**E0401**); malformed keyframes (no `from`/`to`) are **E0403**.
- The timing fields are optional (defaults `duration:"normal"`, `easing:"ease"`, `iteration:1`, `direction:"normal"`); a value outside its closed set is **E0402**.
- A `motion: "X"` prop naming an undefined motion is **E0107**.
- Because the body is a literal record, a motion **cannot read/write slots or emit effects** — it is purely presentational. It composes with `when(...)` and `overlay`, and the generated keyframes are scoped (no global-CSS leak, see [Global CSS / Reset](#_4-10-global-css-reset)). `prefers-reduced-motion: reduce` disables both motion and the transitions above.

Deferred: multi-stop percentage keyframes, color/blur/skew properties.

---

## 4.10 Global CSS / Reset

The runtime brings a minimal reset with it, so an app looks the same in `kumiki dev`, in a build and mounted by a project of its own:

| What | Has | Changed by |
|---|---|---|
| every tile | `box-sizing: border-box` | a `class` |
| a `page` | `padding: 24px`, or none inside another `page` | `pad`: `page(…) {pad: 0}` reaches the edges of the window, and with `h: "100vh"` fills it without a scroll |
| a `heading` | `margin: 0 0 12px`, or what the [theme](#_4-2-design-tokens) makes of it | the `style` prop |
| a `button`, an `input`, a `textarea`, a `select` | the font of what it is in | `size`, `weight` |
| a `button` | `padding: 6px 12px`, `cursor: pointer` | `pad` |
| the page's `<body>`, when it shows the app and nothing else | `margin: 0`, `font-family: system-ui, sans-serif` | the theme's `typography.family` |

They are rules of the layer `kumiki`, so the theme, the CSS of the page and the props win over them ([§4.2](#_4-2-design-tokens)), as they do over the box of a `card` and the line of a `divider`. All but the last are for the tiles alone and match nothing outside the app.

The page is the app's where the app is mounted in the `<body>`, or in an element directly in it, beside which there is nothing but scripts, styles and empty `<div>`s as the app is mounted. Everywhere else the app is a part of a page that has a look of its own: that page keeps its margin and its font, and the app is in that font.

Adding to the reset from the app side is **intentionally impossible**.

Rationale: global CSS becomes an implicit dependency the AI cannot track. All decoration is kept self-contained in tile props.

Exception: meta tags and OG images in `<head>` are declared via `app.meta`:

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

A `page` with a `title` of its own names the document while it is shown ([Standard Library §2.3.1](./stdlib.md#_2-3-1-structural-elements)).
