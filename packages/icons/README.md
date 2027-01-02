# @kumikijs/icons

Built-in icon set for [Kumiki](https://github.com/kumikijs/Kumiki) apps. Each icon is the `d` attribute of a single `<path>` inside a 24×24 viewBox, filled with `currentColor` at render time.

```ts
import { check, ALL_ICONS, ICON_NAMES } from "@kumikijs/icons";
```

## How it reaches a Kumiki app

You usually don't install or import this package by hand. `@kumikijs/vite` and the `kumiki` CLI bring it with them, scan compiled `.kumiki` sources for `icon(name="…")` literals, and bake only the referenced paths into the generated `AppShape.icons`. Apps that don't use icons pay zero bundle cost.

Custom icons go through `theme.icons` — see [Icons](https://kumikijs.dev/spec/style/icons) for the names, the props, and the order in which a name is looked up. A `theme.icons[name]` entry overrides any built-in of the same name.

```kumiki fragment
theme MyTheme = {
    icons: {
        logo: "M3 3h18v18H3z"  # a name of your own, or a built-in one to replace
    }
}
```

## Visual style

Heroicons v2 Solid (MIT) — 24×24 viewBox, single-path, fill-based. Custom registrations should follow the same convention for visual consistency.
