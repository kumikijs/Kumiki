---
"@kumikijs/compiler": patch
---

An `aria-label` on any tile, and an `image`'s `alt`, now has to be a `Text`, so `button(aria-label=42)` or a variant there is reported as E0201 at the value instead of passing `--strict-a11y` and naming the element with something no one wrote as a name.

Both spellings are checked, a named argument and the `{…}` block, and an `aria-label` written at a user tile's call site too. A `Text` slot, an `if` whose branches are `Text`, and `""` still pass, and a wrongly typed name still counts as written, so the element is not also reported as unnamed. The `aria` map's `label` is not checked.
