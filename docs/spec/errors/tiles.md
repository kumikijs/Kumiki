# 11.7 `tile` {#tiles}

Errors about [`tile`](../language/tiles.md) definitions and the [elements](../stdlib/elements.md) in them, and about names that assistive technology needs.

## E0105 `undef-tile` {#e0105}

A `tile` of this name does not exist. The name is written in a `tile`, in `routes` or `sub-routes`, in `error-boundary`, or in a `tile-test`.

```kumiki invalid E0105
tile Header = heading("Shop")
tile Home   = page(Haeder)
```

**Fix**: Correct the spelling, or define the `tile`. Some elements have [another name than in HTML](../tools/fix.md#other-names): a checkbox is `check`, and a `div` is `box`. An [element](../stdlib/elements.md) such as `button` cannot be the target of a route or a test; put it in a `tile`.

## E0005 `tile-cycle` {#e0005}

A `tile` contains itself, directly or through other tiles. An `error-boundary` counts as contained.

```kumiki invalid E0005
type Node = {name: Text, children: List(Node)}

tile Branch in=Node = column(text($1.name), for n in $1.children Branch(n))
```

**Fix**: Write one `tile` for each level, or turn the data into a flat `List` with a [`fn`](../language/functions.md) and repeat over that.

## E0237 `tile-depth` {#e0237}

The tiles nest more than 256 levels deep, counted through the tiles that a `tile` contains.

**Fix**: Reduce the number of tiles that only wrap one another.

## E0128 `value-as-child` {#e0128}

A value stands where a `tile` is expected.

```kumiki invalid E0128
slot count : Int = 0

tile Total = column("Total", text(count.show))
```

**Fix**: Show the value with an element: `text("Total")`.

## E0129 `unrendered-arg` {#e0129}

An element is given an argument that it does not show.

```kumiki invalid E0129
tile Save = button("Save")
```

**Fix**: Write the argument that [the element](../stdlib/elements.md) reads: `button(text="Save")`. `text`, `heading`, `code` and `markdown` show their first argument only, and only the [layout elements](../stdlib/elements.md#layout) take children.

## E0236 `tile-as-content` {#e0236}

A `tile` stands where an element expects a value, such as a `when` in a `text`.

```kumiki invalid E0236
slot saved : Bool = false

tile State = text(when(saved, text("Saved")))
```

**Fix**: Choose the value with `if`: `text(if saved then "Saved" else "")`. Or put the `tile` in a container such as `column`.

## E0220 `boundary-fallback-input` {#e0220}

The `tile` of an [`error-boundary`](../lifecycle/errors.md#error-boundary) has an `in=` other than `PanicInfo`, or reads `$1` without an `in=`.

```kumiki invalid E0220
tile Failed in=Text = text("Error: " + $1)

tile Chart error-boundary=Failed = text("chart")
```

**Fix**: Write `in=PanicInfo`, and read `$1.message`.

## E0244 `reserved-attribute` {#e0244}

An attribute has a name that starts with `data-kumiki-`.

```kumiki invalid E0244
tile Save = button(text="Save", data-kumiki-tile="save")
```

**Fix**: Choose another name, such as `data-tile`. To find an element in a test, use [`test-id`](../stdlib/props.md).

## W0213 `handler-on-inert-tile` {#w0213}

The element does not raise this event, so the handler never runs. [Event handlers](../language/tiles.md#handlers) lists the elements for each handler.

```kumiki invalid W0213
slot opened : Bool = false

tile Card = card(text("Details"), onClick=open)

reducer open on=app.start do= opened := true
```

**Fix**: Put the handler on an element that has the event, such as a `button` inside the `card`.

## W0222 `unread-prop` {#w0222}

The element does not have this prop, and no `reducer` reads it from `$el`.

```kumiki invalid W0222
tile Save = button(text="Save", disable=true)
```

**Fix**: Correct the spelling: `disabled`. In place of the HTML `tabindex`, write [`tab-stop`](../lifecycle/accessibility.md#keyboard). [Props](../stdlib/props.md) lists those of every element, and [Style props](../style/props.md) those for the appearance.

## W0234 `unknown-prop-value` {#w0234}

A prop that takes [one of a few words](../stdlib/props.md#words) has another text, which does nothing.

```kumiki invalid W0234
tile Names = column(text("Ann"), text("Bob")) {align: "centre"}
```

**Fix**: Use one of the words in the message: `align: "center"`.

## W0238 `unguarded-get` {#w0238}

A `tile` reads the `.get` of an [`Option`](../stdlib/collections.md#option) or a [`Result`](../stdlib/collections.md#result), and nothing around it makes sure that there is a value. Without one the page [panics](../lifecycle/errors.md#panic).

```kumiki invalid W0238
slot note : Option(Text) = None

tile Note = text(note.get)
```

These make sure of it.

| Around the `.get` | Example |
|---|---|
| the branch of a `match` | `match note with \| Some(_) -> text(note.get) \| None -> ()` |
| a condition of `when`, `if`, `&&` or `\|\|` | `when(note.is-some, text(note.get))` |
| an `fn` whose body is such a condition | `when(has-note(note), text(note.get))` |
| a `filter` | `for t in todos.filter($1.due.is-some) text(t.due.get.show)` |

For `m.get(k)` the condition is `m.has(k)`, and for `xs.head` and `xs.last` it is `!xs.is-empty` or `xs.length > 0`. A condition around a [`route-outlet()`](../routing/nested.md) counts for the child `tile` too, whose body does not run while the outlet is not shown.

A `.get` is not reported in these places.

- Inside a `tile` with an [`error-boundary`](../lifecycle/errors.md#error-boundary), and in the value that a call hands to one
- On a `slot` that starts as a `Some` or an `Ok`, when no `reducer` and no `bind` writes anything else to it

**Fix**: Put one of them around it, or write `note.get-or("")`.

## W0244 `missing-file` {#w0244}

The program writes out the URL of an image, a video or an icon, and [`kumiki build`](../runtime/build.md#public) has no file for it, so the page shows a broken one. Only a build reports this. A URL of another site is not looked at.

**Fix**: Put the file in `public/`, next to the program, at the path in the message. Where the app is served under a [base path](../runtime/build.md#base), write the URL without the `/` before it: `image(src="logo.svg", alt="Logo")`.

## E0701 `a11y-button` {#e0701}

A `button` has neither `text` nor `aria-label`. E0701, E0702, E0703, E0705 and E0706 are reported with [`--strict-a11y`](../tools/cli.md#check).

```kumiki invalid E0701
slot open : Bool = true

tile CloseBtn = button(onClick=close)

reducer close on=app.start do= open := false
```

**Fix**: Write `text="Close"`, or `aria-label="Close"` for a button that shows no text.

## E0702 `a11y-image` {#e0702}

An `image` has no `alt`.

```kumiki invalid E0702
tile Logo = image(src="/logo.png")
```

**Fix**: Describe the image in `alt`. Write `alt=""` for a decoration.

## E0703 `a11y-link` {#e0703}

A `link` has neither a text nor `aria-label`.

```kumiki invalid E0703
tile HomeLink = link(to="/")
```

**Fix**: Write the text: `link("Home", to="/")`.

## E0705 `a11y-label-for` {#e0705}

The `for` of a `label` names an `id` that no element has.

```kumiki invalid E0705
slot email : Text = ""

tile EmailField = row(label(text="Email", for="mail"), input(id="email", bind=email, aria-label="Email"))
```

**Fix**: Write the `id` of the control. In a `for`, compute both the same way: `for="row-" + t.id`.

## E0706 `a11y-control` {#e0706}

An input element has no name: no `aria-label`, and no [`label`](../forms/controls.md#label) that points to its `id`. A `placeholder` is not a name.

```kumiki invalid E0706
slot email : Text = ""

tile EmailField = input(type="email", bind=email, placeholder="you@example.com")
```

**Fix**: Write `aria-label="Email"`, or a `label` with `for` and the `id` of the element. A `check`, a `radio` and a `switch` also take `label="…"`.
