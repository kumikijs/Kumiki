---
"@kumikijs/compiler": patch
---

A builtin's `class`, `id`, `role` and `test-id` now have to be a `Text`, and its `style` a record or `Text`-keyed `Map` of `Text` or numbers, so `text("x") {class: 7}` or `{style: {color: true}}` is reported as E0201 at the value instead of rendering no class or no color.

Both spellings are checked, a named argument and the `{…}` block. A `style` literal is judged declaration by declaration, a number in it is a length in px as before, and a `@` token reference passes. A common prop written on a user tile is not checked, as with the other typed props.
