# 4.3 Layout {#layout}

How elements are arranged is decided by which [structural element](../stdlib/elements.md) holds them. This section defines the props for their spacing, alignment and size.

| Arrangement | Elements |
|---|---|
| top to bottom | `column`, `stack`, `page` |
| top to bottom, once it has a `gap`, an `align` or a `justify` | `box`, `card`, `panel`, `region`, `form`, `fieldset`, `list` |
| side by side | `row` |
| in a grid | [`grid`](#grid) |
| one over another | [`overlay`](#overlay) |

## 4.3.1 Rows and Columns {#row-column}

Style props decide how a `row`, a `column` and the other elements of the table above lay out their children.

```kumiki fragment
tile Toolbar = row(
    heading("Inbox"),
    row(button(text="Refresh"), button(text="Delete")) {gap: "sm"}
) {justify: "between", align: "center", gap: "md", wrap: true}
```

| Props | Value | Meaning |
|---|---|---|
| `gap` | a token of `spacing` or a length | The space between the children |
| `align` | `"start"` `"center"` `"end"` `"stretch"` `"baseline"` | The alignment across the direction of the children |
| `justify` | `"start"` `"center"` `"end"` `"between"` `"around"` `"evenly"` | How the room left along that direction is shared out |
| `wrap` | `Bool` | `true` lets children that do not fit go to the next line. Left out, all stay in one line, which may be wider than the window |

- `align` and `justify` also take a value of the CSS `align-items` and `justify-content`, such as `"space-between"`.
- `wrap` is of a `row`, a `column`, a `stack` and a `page` only.
- A `card` and the others of its line in the table lay out their children as HTML does until one of these props is written: texts and buttons follow each other on a line.
- Where one of them has a `display` in its own `style`, or by a CSS rule of the page for its `class`, that lays out the children in place of the column. A rule with `display: flex` says the `flex-direction` too.
- On any other element these props do nothing and get [W0222](../errors/tiles.md#w0222). To space what is in a `modal`, put it in a `column`.

### Aligning a Text {#text-align}

On a `text`, a `heading`, a `label`, a `link`, a `markdown` and a `table-cell`, `align` decides where the text stands in the width of the element.

```kumiki fragment
tile Welcome = heading("Welcome") {align: "center"}
tile Total   = table-row(table-cell(text("Total")), table-cell(text("42")) {align: "end"})
```

- The words are `"start"`, `"center"` and `"end"`. A value of the CSS `text-align` works too, such as `"justify"`.
- A `text`, a `label` and a `link` with an `align` take a line of their own.

## 4.3.2 `grid` {#grid}

A `grid` decides its columns and rows by `cols` and `rows`, and puts the children into them in order.

```kumiki fragment
tile Cards = grid(
    card(text("Sales")), card(text("Visitors")), card(text("Stock"))
) {cols: {base: 1, md: 3}, gap: "md"}

tile Shell = grid(
    box(text("Menu")), box(text("Content"))
) {cols: ["240px", "1fr"], gap-x: "lg"}
```

| Value of `cols` and `rows` | Meaning |
|---|---|
| `Int` | The number of columns (rows) of the same size |
| `List` | The size of each column (row). A text is a CSS size, and a number is a share of the room left |
| `Text` | A value of the CSS `grid-template-columns` (`grid-template-rows`) |

`gap`, `gap-x` and `gap-y` set the space between them. A column given by a number stays as wide as its share, however wide its content is.

## 4.3.3 `overlay` {#overlay}

An `overlay` shows its first child as usual and puts the others over it. The children on top do not change the size or the place of the first.

```kumiki fragment
slot saving : Bool = true

tile Editor = overlay(
    column(heading("Draft"), text("Body")),
    when(saving, box(spinner()) {bg: "surface", pad: "sm"})
) {align: "top-right"}
```

| `align` | Where the children on top go |
|---|---|
| `"center"` | the center (the default) |
| `"top"`, `"bottom"`, `"left"`, `"right"` | the middle of that side |
| `"top-left"`, `"top-right"`, `"bottom-left"`, `"bottom-right"` | that corner |

- Where no child on top is drawn, the element below can be clicked. To keep clicks from it, put a `box` with `{w: "full", h: "full"}` on top.
- For a dialog over the whole window, use a [`modal`](../stdlib/overlays.md).

## 4.3.4 Size {#sizing}

| Props | Meaning |
|---|---|
| `w`, `h` | The width and the height |
| `min-w`, `min-h` | The least width and height |
| `max-w`, `max-h` | The greatest width and height |
| `aspect` | The ratio of width to height, such as `"16/9"` |

| Value | Meaning |
|---|---|
| a number | px |
| `"full"` | all of the container |
| any other text | a CSS length, such as `"50vh"`, `"32rem"` or `"auto"` |

- A size includes the padding and the border.
- The tokens of `spacing` and the like do not work here.
- A word that is wider than its element breaks, and a long line of `code` scrolls in its own box.
- The words of what stands side by side stay whole: in a `row`, a `grid`, a `table`, an element with a `w` of `"min-content"`, and one whose own `style` lays it out as such. A CSS rule of the page that does so has to say `overflow-wrap: break-word` itself.

## 4.3.5 Values by Width {#responsive}

A value written as `{base: …, md: …}` changes with the width of the window.

```kumiki fragment
tile Menu = row(link(to="/", text="Home")) {hidden: {base: true, md: false}}

tile Layout = column(Menu, text("Content")) {
    pad: {base: "sm", lg: "xl"},
    gap: {base: "sm", md: "md"}
}
```

| Key | Used at |
|---|---|
| `base` | widths below every other key |
| `sm` `md` `lg` `xl`, and names added in [`breakpoints`](./theme.md#syntax) of the `theme` | that width and above. When several apply, the widest one is used |

Any other key is [W0235](../errors/style.md#w0235).

These props take such a value. Any other prop gives [E0201](../errors/types.md#e0201).

- The [style props](./props.md#list), except `style`, the animation props, the `size` of an `icon` or a `spinner`, and the `align` of an `overlay`.
- `cols` and `rows` of a `grid`, `max-height` of a `scroll`, and [`hidden`](../stdlib/props.md#behavior).
