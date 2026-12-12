---
"@kumikijs/compiler": patch
---

An `aria-label` on any tile, and an `image`'s `alt`, must now be a `Text`: `button(aria-label=42)` or a variant there is E0201 at the value, where it used to compile and name the element "42" or the variant's tag (an `alt` was dropped).

Both spellings are checked, a named argument and the `{…}` block, and an `aria-label` written at a user tile's call site too. So is an `alt` written there when the tile's root may render an `image`: with `tile Pic = image(src=u, alt="Logo")`, `Pic {alt: 42}` replaced the root's `alt`, and the image rendered with none while E0702 was satisfied by the root's. A `Text` slot, an `if` whose branches are `Text`, and `""` still pass, and a wrongly typed name still counts as written, so the element is not also reported as unnamed. The `aria` map's `label` is not checked.
