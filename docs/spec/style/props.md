# 4.2 Style Props {#style-props}

Style props change the look of an element. Every element takes them.

```kumiki fragment
slot saving : Bool = false

tile Notice = box(
    heading("Notice") {size: "lg", weight: "bold"},
    text("We are closed tomorrow") {color: "muted"},
    button(text="Close", disabled=saving) {
        bg: "primary", color: "surface", hover: {shadow: "md"}, disabled: {bg: "muted"}
    }
) {bg: "surface", pad: "md", radius: "md", shadow: "sm"}
```

## 4.2.1 List {#list}

| Props | Value | What they change |
|---|---|---|
| `bg` | a token of `colors` or a CSS color | the background |
| `color` | a token of `colors` or a CSS color | the color of the text |
| `pad` | a token of `spacing` or a length | the padding |
| `pad-x`, `pad-y` | a token of `spacing` or a length | the padding at the sides, and above and below |
| `gap` | a token of `spacing` or a length | the space [between the children](./layout.md#row-column) |
| `gap-x`, `gap-y` | a token of `spacing` or a length | the space between the children sideways, and up and down |
| `radius` | a token of `radius` or a length | the corners |
| `shadow` | a token of `shadow` or a CSS shadow | the shadow |
| `size` | a token of `typography.size` or a length | the font size |
| `weight` | a token of `typography.weight` or a number | the font weight |
| `strike` | `Bool` | a line through the text |
| `bold`, `italic` | `Bool` | bold and italic, on a `text` only |
| `align`, `justify`, `wrap` | — | [how the children are arranged](./layout.md#row-column), and for `align` also [where a text stands](./layout.md#text-align) |
| `w`, `h`, `min-w`, `max-w`, `min-h`, `max-h`, `aspect` | — | [the size](./layout.md#sizing) |
| `transition`, `transition-duration`, `motion` | — | [animation](./motion.md) |
| `style` | a record or a `Map` | [CSS properties](#css) |

The `size` of an `icon` or a `spinner` is the size of the element itself, not of its text.

## 4.2.2 Tokens {#tokens}

A prop is written with the name of a token as a text. The name is looked up in the [`theme`](./theme.md) and then in the [built-in tokens](./theme.md#built-in).

- A text that names no token is a CSS value, such as `bg: "#fff"` or `pad: "1rem"`.
- A number in a prop that takes a length is in px, such as `pad: 16`. In `weight` and `aspect` it has no unit.
- A text that is neither gets [W0224](../errors/style.md#w0224), and the browser ignores it.
- `@section.name` is an expression for the value of a token, such as `@colors.primary`, `@spacing.md` or `@typography.size.lg`. A token that does not exist gets [W0224](../errors/style.md#w0224).
- To change a value by the width of the window, write a [value by width](./layout.md#responsive).

## 4.2.3 Styles of a State {#states}

A record under the name of a state is a style used while the element is in that state.

| Name | Used while | Elements |
|---|---|---|
| `hover` | the pointer is over the element | every element |
| `active` | the element is pressed | every element |
| `focus` | the element has the focus | `button` `link` `input` `textarea` `select` `check` `radio` `switch` `slider` `editable` `video` `scroll` `details`, and any with a [`tab-stop`](../lifecycle/accessibility.md#keyboard) |
| `disabled` | the element is disabled | `button` `input` `textarea` `select` `check` `radio` `switch` `slider` `editable` |
| `checked` | the element is ticked or chosen | `check` `switch` `radio` |
| `selected` | the element is chosen | `radio` |

- The record takes the props of the [list](#list), except `transition`, `transition-duration` and `motion`.
- When several states hold, the last one in this order is used: `selected`, `checked`, `hover`, `focus`, `active`, `disabled`.
- A state the element is never in gets [W0222](../errors/tiles.md#w0222).
- `disabled` and `selected` with a `Bool` in place of a record [disable or choose the element](../forms/controls.md#common). To use both, write the `Bool` inside `( )`, as above.

## 4.2.4 CSS {#css}

`style` holds CSS properties and their values. Use it for a look that no other prop gives.

```kumiki fragment
tile Badge = text("New") {
    style: {
        letter-spacing: "0.05em",
        margin-top: -4,
        border: "1px solid",
        border-color: @colors.primary
    }
}
```

- A value is a text or a number. A number is in px, such as `margin-top: -4`. It has no unit in a property of your own (`--name`) or where CSS takes a number without one, such as `opacity`, `z-index`, `font-weight`, `line-height` and `flex`.
- The value of a token is written `@colors.primary`.
- `class` takes the names of classes that the CSS of the page defines.

## 4.2.5 Precedence {#precedence}

When several places decide the same look, the later one in this list wins.

1. The [default look](./theme.md#defaults)
2. The `theme`
3. The CSS of the page, `class` included
4. The style props
