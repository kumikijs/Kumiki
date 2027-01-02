# 4.4 Icons {#icons}

An `icon` is an [element](../stdlib/elements.md) that shows an icon by its name.

```kumiki fragment
tile Saved = row(icon(name="check-circle") {size: "md", color: "primary"}, text("Saved"))
```

| Props | Value | Meaning |
|---|---|---|
| `name` | `Text` | The name of the icon, written with `name=` and not as a positional argument |
| `size` | `"sm"` `"md"` `"lg"` `"xl"`, a number, or a CSS length | The size: 16, 24, 32 and 48 px in this order. A number is in px. Left out, the size of the text around it |
| `color` | a token of `colors` or a CSS color | The color. Left out, the color of the text around it |

An icon is not read aloud. Give a `link` with only an icon an [`aria-label`](../lifecycle/accessibility.md).

## 4.4.1 Built-in Icons {#built-in}

| Group | Names |
|---|---|
| Status | `check` `check-circle` `x` `x-circle` `info` `alert-triangle` `alert-circle` `help-circle` `shield-check` `shield-exclamation` |
| Direction | `chevron-up` `chevron-down` `chevron-left` `chevron-right` `chevrons-left` `chevrons-right` `arrow-up` `arrow-down` `arrow-left` `arrow-right` `arrow-up-right` `arrow-down-left` `caret-up` `caret-down` |
| Actions | `plus` `minus` `edit` `pencil` `trash` `save` `copy` `clipboard` `search` `filter` `refresh` `settings` `more-horizontal` `more-vertical` `share` `print` |
| Common | `home` `user` `users` `bell` `calendar` `clock` `star` `heart` `bookmark` `eye` `eye-off` `menu` `sun` `moon` |
| Files | `file` `file-text` `folder` `folder-open` `download` `upload` `external-link` `link` `paperclip` `image` |
| Sign-in and devices | `lock` `unlock` `key` `mail` `phone` `camera` `microphone` `wifi` |

A built-in icon works only when `name` is a text literal. When a value such as a `slot` decides the name, write every icon it may name as an [icon of your own](#custom).

## 4.4.2 Icons of Your Own {#custom}

`icons` of a `theme` holds names and shapes. A name that a built-in icon has replaces that icon.

```kumiki
theme Brand = {
    icons: {
        logo: "M3 3h18v18H3z",
        up:   "M12 4l8 16H4z",
        down: "M12 20L4 4h16z"
    }
}

slot rising : Bool = true

tile Home = page(icon(name="logo"), icon(name=if rising then "up" else "down"))

app Logo
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = Brand
```

The value is the `d` attribute of a `<path>` in an SVG that is 24 wide and 24 high.

## 4.4.3 Unknown Names {#unknown}

A name that is neither built in nor in the `theme` shows as the text `[name]`. `kumiki check --strict-icons` reports an unknown name written as a literal as [E0704](../errors/style.md#e0704).
