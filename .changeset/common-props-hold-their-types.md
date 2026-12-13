---
"@kumikijs/compiler": patch
---

A builtin's `class`, `id`, `role` and `test-id` now have to be a `Text`, and its `style` a record or `Text`-keyed `Map` of `Text` or numbers, so `text("x") {class: 7}` or `{style: {color: true}}` is reported as E0201 at the value instead of rendering no class or no color.

A number in `id`, `role` or `test-id` used to be written as its text and is refused too: write `item.id.show`. Both spellings are checked, a named argument and the `{…}` block. A `style` literal is judged declaration by declaration, a number in it is a length in px as before, a `@` token reference passes, and an empty `{}` as a declaration's value is refused. None of these five is checked when written on a user tile, as with the other typed props; `aria-label` is, on every tile.
