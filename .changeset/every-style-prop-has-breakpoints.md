---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
---

A breakpoint map such as `size: {base: "sm", md: "xl"}` works on every style prop: `size`, `color`, `bg`, `radius`, `shadow`, `weight`, `strike`, `bold`, `italic` and `wrap` take one too, where it was dropped without a word.

`check` reports a map on a prop that reads one value: the `size` of an `icon` or a `spinner`, and the `align` of an `overlay`.
