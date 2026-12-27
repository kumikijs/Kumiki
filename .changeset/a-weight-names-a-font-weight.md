---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

`weight` takes a `typography.weight` token of the theme, with `normal`, `medium` and `bold` built in, or any CSS weight, `bold: true` and `italic: true` style a `text`, in a state's block too, and `size: "xs"` has a built-in font size.

`weight` used to read `"bold"` alone and to write 700 for it whatever the theme said. A `weight` that names no token and is no CSS weight is now W0224, and a `bold` or `italic` that is not a `Bool` is E0201.
