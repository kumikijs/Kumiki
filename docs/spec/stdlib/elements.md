# 2.5 Built-in Elements {#elements}

Built-in elements are the parts of a screen that a [`tile`](../language/tiles.md) is made of. This page lists them and defines the props of each.

Besides the props listed here, every element takes the [common props](./props.md) and the [style props](../style/props.md).

"Content" in the tables is what goes in the parentheses without a name ([Calling elements](../language/tiles.md#call)).

## 2.5.1 Layout {#layout}

These elements lay out other tiles. Their content is any number of tiles. The props that place them are defined in [Layout](../style/layout.md).

| Element | Layout or use | HTML |
|---|---|---|
| `page` | A whole page, from top to bottom | `<div>` |
| `column`, `stack` | From top to bottom. The two are the same | `<div>` |
| `row` | Side by side | `<div>` |
| `grid` | In a grid | `<div>` |
| `overlay` | The second and later ones on top of the first | `<div>` |
| `box` | A container with no look of its own, to decorate | `<div>` |
| `card` | A container with a border and a shadow, which stands out from the page | `<div>` |
| `panel` | A container with a border, which groups its content | `<div>` |
| `region` | A named section. `aria-label` gives the name | `<div>` |
| `scroll` | A container that scrolls when its content is larger | `<div>` |
| `divider` | A line between things. It takes no content | `<hr>` |

| Element | Prop | Type | Meaning |
|---|---|---|---|
| all but `divider` and `overlay` | `as` | `Text` | The HTML element to use in place of the `<div>`: `"section"`, `"header"`, `"nav"`, `"main"`, `"footer"`, `"aside"`, `"article"`, `"output"` or `"div"` |
| `page` | `title`, `description`, `og-image`, `canonical` | `Text` | What the [head of the document](#page) says while the page is shown |
| `grid` | `cols`, `rows` | `Int`, `List` or `Text` | How the columns and rows are divided ([Grid](../style/layout.md#grid)) |
| `overlay` | `align` | `Text` | Where the ones on top are placed ([Overlay](../style/layout.md#overlay)) |
| `scroll` | `direction` | `Text` | The direction it scrolls: `"vertical"` or `"horizontal"`, or both when left out |
| `scroll` | `max-height` | `Int` or `Text` | The height above which it scrolls |
| `divider` | `orientation` | `Text` | `"horizontal"`, the default, or `"vertical"` |

### The Head of a Page {#page}

A `page` can say what the document is while it is shown.

| Prop | Meaning |
|---|---|
| `title` | The title of the document |
| `description` | Its description, which a search result shows |
| `og-image` | The URL of the image shown where the page is shared, with its `https://` |
| `canonical` | The one URL of a page that can be opened at several |

```kumiki fragment
type Product = {id: Text, name: Text, about: Text, photo: Text}

tile Shown in=Product = page(heading($1.name), text($1.about)) {
    title:       $1.name,
    description: $1.about,
    og-image:    $1.photo,
    canonical:   "https://shop.example/products/" + $1.id
}
```

- They can be computed from slots, and follow them.
- One that is left out is that of the [`meta`](../language/app.md#meta) of the `app`.
- Of a `page` inside another, as with [nested routes](../routing/nested.md), those of the inner one are used.
- Most of what makes a preview of a link runs no script, and sees them only in a page that was [rendered on a server](../runtime/ssr.md).

## 2.5.2 Text {#text}

| Element | Content | What it shows | HTML |
|---|---|---|---|
| `text` | a value | Text | `<span>` |
| `heading` | a value | A heading | `<h1>` to `<h6>` |
| `code` | a value | Code | `<pre><code>` |
| `markdown` | a value | [Markdown](#markdown) | depends on the text |
| `link` | a value, or `text` | [A link to another page](../routing/navigation.md#link) | `<a>` |

A value that is not a `Text` is shown as its [`show`](./values.md#show).

| Element | Prop | Type | Meaning |
|---|---|---|---|
| `text` | `bold`, `italic` | `Bool` | Bold, italic |
| `text` | `strike` | `Bool` | A line through the text |
| `heading` | `level` | `Int` | The level of the heading, from 1 to 6. 1 when left out |
| `code` | `lang` | `Text` | The name of the language, written as the attribute `data-lang` |
| `link` | `to`, `params`, `query`, `external`, `prefetch` | — | Defined in [Links](../routing/navigation.md#link) |

The size and the color of text are [style props](../style/props.md).

### `markdown` {#markdown}

`markdown` shows a text written in Markdown. It reads these forms.

| Kind | Written as |
|---|---|
| Paragraph | lines up to an empty one. A line break inside stays a line break |
| Heading | `# …` to `###### …` |
| Emphasis | `*…*`, `**…**`, or the same with `_` |
| Code | `` `…` ``, or lines between ```` ``` ```` or `~~~` |
| Quote | `> …` |
| List | `- …`, `* …`, `+ …`, `1. …` |
| Rule | `---`, `***`, `___` |
| Link | `[text](URL "title")`, `<https://…>` |
| Image | `![description](URL)`, shown as a link and not as an image |
| A mark as it is | `\` before the mark |

Anything else, such as HTML tags, tables and strikethrough, is shown as it is written. A text written by a user never runs a script.

## 2.5.3 Images and Icons {#media}

These elements take no content.

| Element | What it shows | HTML |
|---|---|---|
| `image` | An image | `<img>` |
| `icon` | An [icon](../style/icons.md) | `<span><svg>` |
| `video` | A video | `<video>` |

| Element | Prop | Type | Meaning |
|---|---|---|---|
| `image`, `video` | `src` | `Text` | The URL of the file ([where it goes](../runtime/build.md#public)) |
| `image` | `alt` | `Text` | What the image shows, or `""` for decoration |
| `image` | `width`, `height` | `Int` | The size in px, which reserves the place before the image is loaded |
| `image` | `loading` | `Text` | `"lazy"` loads it when it comes near the screen, `"eager"` at once |
| `icon` | `name` | `Text` | The name of the icon |
| `icon` | `size` | `Text` or `Int` | The size of the icon |
| `video` | `controls` | `Bool` | Shows the play button and the like |
| `video` | `autoplay` | `Bool` | Plays by itself |

## 2.5.4 Input {#input}

These elements take what the user does. They are defined in [Input elements](../forms/controls.md) and [Forms](../forms/form.md).

| Element | Content | Use |
|---|---|---|
| `button` | none | A button |
| `input` | none | One line of text, a date, a file and others |
| `textarea` | none | Several lines of text |
| `editable` | a value, or `text` | Text that is edited where it is shown |
| `check`, `switch` | none | On or off |
| `radio` | none | One of several |
| `select` | none | One of a list |
| `slider` | none | A number within a range |
| `form` | any number of tiles | Sends several inputs together |
| `fieldset` | any number of tiles | Puts a caption on several inputs |
| `label` | a value, or `text` | The name of an input |
| `error` | none | The message about a mistake in an input |

## 2.5.5 Lists and Tables {#lists}

Their content is any number of tiles.

| Element | Use | HTML |
|---|---|---|
| `list` | A list | `<ul>`, or `<ol>` with `ordered=true` |
| `list-item` | An item of a list | `<li>` |
| `table` | A table | `<table>`, with a `<caption>` for its `caption` |
| `table-head`, `table-body` | The rows at the head of a table, its other rows | `<thead>`, `<tbody>` |
| `table-row` | A row of a table | `<tr>` |
| `table-cell` | A cell of a table | `<td>`. `<th scope="col">` in a `table-head`, `<th scope="row">` with `header=true` |

| Element | Prop | Type | Meaning |
|---|---|---|---|
| `list` | `ordered` | `Bool` | `true` numbers the items |
| `table` | `caption` | anything | What the table is of, shown over it and read out as its name |
| `table-cell` | `header` | `Bool` | `true` makes it the header of its row. `false` takes the header off a cell of a `table-head` |
| `table-cell` | `colspan`, `rowspan` | `Int` | The number of columns, of rows it spans |

```kumiki fragment
type Item = {name: Text, price: Int}

slot items : List(Item) = [{name: "apple", price: 120}]

tile Prices = table(
                table-head(table-row(table-cell(text("Name")), table-cell(text("Price")))),
                table-body(for item in items
                  table-row(table-cell(text(item.name), header=true), table-cell(text(item.price)))
                    {key: item.name}),
                caption="Prices today")
```

In this table, a screen reader says "Price" and "apple" along with `120`.

## 2.5.6 Overlays {#overlays}

These are defined in [Overlays](./overlays.md). Their content is tiles, except for `toast`.

| Element | Use |
|---|---|
| `modal` | Comes up in the middle of the screen and keeps the rest out of reach |
| `drawer` | Comes up at a side of the screen and keeps the rest out of reach |
| `popover` | Comes up next to another element |
| `tooltip` | Explains the control in it, to the pointer and to the keyboard |
| `details` | Opens when its heading is pressed |
| `toast` | A short notice |

## 2.5.7 Progress {#feedback}

These elements take no content.

| Element | Use |
|---|---|
| `spinner` | A turning mark that says something is loading |
| `progress` | A bar that says how far something is |
| `skeleton` | A gray shape in place of what is loading |

| Element | Prop | Type | Meaning |
|---|---|---|---|
| `spinner` | `size` | `Text` | `"sm"`, `"md"`, `"lg"` or `"xl"`. The size of the text around it when left out |
| `progress` | `value` | `Float` | How far it is |
| `progress` | `max` | `Float` | The value at the end. 1 when left out |
| `skeleton` | `kind` | `Text` | `"box"`, the default, `"text"` or `"circle"` |
| `skeleton` | `h` | `Int` or `Text` | The height, and the width too for a `"circle"` |

## 2.5.8 Child Routes {#outlet}

`route-outlet()` is where the tile of a child route is shown ([Nested routes](../routing/nested.md)).
