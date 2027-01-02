# 2.7 Common Props {#props}

This page defines the props that every [element](./elements.md) takes. The props of a single element are defined where the element is, and the ones for its looks in [Style props](../style/props.md).

How to write props is defined in [the `tile` layer](../language/tiles.md#props).

## 2.7.1 Props That Become HTML Attributes {#html}

| Prop | Type | In the HTML |
|---|---|---|
| `id` | `Text` | The attribute `id`, and the name after the `#` of a [selector](../language/reducers.md#selectors) |
| `class` | `Text` | The attribute `class`. Several may be written with blanks between them |
| `style` | a record or a `Map` | The attribute `style`, from pairs of a CSS property and its value ([Writing CSS](../style/props.md#css)) |
| `role` | `Text` | The attribute `role` |
| `aria-label` | `Text` | The attribute `aria-label`, the name a screen reader says |
| `aria-…` | anything | The attribute of that name |
| `aria` | a record or a `Map` | An attribute `aria-…` for each field: `aria: {expanded: open}` is `aria-expanded` |
| `data-…` | anything | The attribute of that name. A name that starts with `data-kumiki-` cannot be used ([E0244](../errors/tiles.md#e0244)) |
| `test-id` | `Text` | The attribute `data-kumiki-test`, by which a [browser test](../testing/browser.md) finds the element |

- Where the type is "anything", the attribute holds the [`show`](./values.md#show) of the value. `aria-expanded: open` is `"true"` or `"false"`.
- A prop of any other name is not in the HTML. It only reaches a [`reducer`](../language/reducers.md#payload) as a value of an event.

```kumiki fragment
slot open : Bool = false

tile MenuBtn = button(text="Menu") {id: "menu", aria-expanded: open, data-section: "header"}
```

## 2.7.2 Props That Decide the Behavior {#behavior}

| Prop | Type | Meaning |
|---|---|---|
| `key` | anything | Tells the rows of a list apart ([`key`](../runtime/rendering.md#key)) |
| `hidden` | `Bool` | While `true`, neither shown nor read out. What is being typed in it is kept. It may differ by the width of the screen ([Screen widths](../style/layout.md#responsive)) |
| `tab-stop` | `Bool` | Whether the Tab key stops at it, `true` for an element that is no control too ([Written in the Program](../lifecycle/accessibility.md#keyboard)) |
| `bind` | a path of a `slot` | Ties an input to a slot ([`bind`](../forms/binding.md)). Only for input elements ([E0243](../errors/forms.md#e0243)) |
| `onClick` and others | the name of a `reducer` | Runs the reducer on the event ([Event handlers](../language/tiles.md#handlers)) |

`modal`, `drawer` and `popover` take neither `hidden` nor `tab-stop`. Their [`open`](./overlays.md#opening) shows and hides them.

## 2.7.3 Types {#types}

The value of a prop must be assignable to the type in its table ([E0201](../errors/types.md#e0201)). A text is not read as a value of another type: `disabled="true"` and `level="2"` are errors. Write `disabled=true` and `level=2`.

## 2.7.4 Props That Take a Word {#words}

These props take a `Text` that is one of a few words. Any other does nothing ([W0234](../errors/tiles.md#w0234)).

<!-- words:start -->

| Prop | Element | Words |
|---|---|---|
| `align` | `page` `column` `stack` `row` `box` `card` `panel` `region` `form` `fieldset` `list` `grid` | `start`, `center`, `end`, `stretch`, `baseline` |
| `align` | `text` `heading` `label` `link` `markdown` `table-cell` | `start`, `center`, `end` |
| `align` | `overlay` | `center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right` |
| `justify` | `page` `column` `stack` `row` `box` `card` `panel` `region` `form` `fieldset` `list` `grid` | `start`, `center`, `end`, `between`, `around`, `evenly` |
| `direction` | `scroll` | `vertical`, `horizontal` |
| `orientation` | `divider` | `horizontal`, `vertical` |
| `side` | `drawer` | `left`, `right` |
| `placement` | `tooltip` | `top`, `bottom`, `left`, `right` |
| `placement` | `popover` | `top`, `top-end`, `bottom`, `bottom-end`, `left`, `left-end`, `right`, `right-end` |
| `kind` | `toast` | `info`, `success`, `warn`, `error` |
| `kind` | `skeleton` | `box`, `text`, `circle` |
| `loading` | `image` | `lazy`, `eager` |
| `when` | `error` | `visited`, `always` |

<!-- words:end -->
