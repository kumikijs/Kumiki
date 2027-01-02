---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A number in a style has the unit that CSS asks for: `pad: 16` and `gap: 12` are px, and `style: {opacity: 0.5, line-height: 2}` has no unit.

- `opacity: 0.5`, `z-index: 3` and `font-weight: 600` were written with `px`, and `pad`, `gap`, `radius` and `size` with a number had no effect.
- A program that wrote `style: {line-height: 24}` for 24px now has to write `"24px"`.
- `kumiki check` warns (W0224) of a length in quotes without a unit, such as `pad: "16"`, and of a word that is no size in `w`, `h` and their limits.
