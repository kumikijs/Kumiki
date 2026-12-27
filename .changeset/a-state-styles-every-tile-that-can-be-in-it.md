---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

`hover`, `focus`, `active`, `disabled`, `selected` and `checked` style every tile that can be in the state, over the tile's own style.

- A state's block takes every style shorthand, the sizing props and a `style` block, reads them by the active theme, and wins over the same property on the tile.
- `disabled: {…}` on a control and `selected: {…}` on a `radio` are the state's style, beside the `Bool` of the same name.
- `kumiki check` reports a state the tile cannot be in, and an entry of the block that is no style prop (W0222), and a value that is no block where a state's style belongs (E0201).
