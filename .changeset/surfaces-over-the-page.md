---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A `modal`, a `drawer` and a `popover` open over everything else on the page, with a default look that fits a phone, and their style props are those of the panel.

- The style props, the `id`, the `class` and the `aria` of a `modal` are now those of the dialog, and no longer those of the backdrop, which always covers the window. A program that styled the backdrop on purpose sets the look of the dialog now.
- A `drawer` is as high as the window, `20rem` wide, and dims the page behind it. It keeps that out of reach and takes the focus, as a `modal` does. Use a `region` for what stays beside the page.
- A `popover` with a `placement` is placed in the window. It moves to the other end or the opposite side where it would cross an edge of that, and is cut off by no tile around it. `placement` takes `top-end`, `bottom-end`, `left-end` and `right-end` too.
- The page behind an open `drawer` does not scroll.
- `kumiki fix` offers `region`, and no longer `drawer`, for `sidebar`.
