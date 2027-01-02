---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

A theme can be built on another: `theme Dark = Light {colors: {…}}` has every token of `Light`, with its own in their place.

- `refs`, `rename` and `remove` follow the name from one theme to the other. A name of no theme is E0118, which `kumiki fix` repairs, and a theme that leads back to itself is E0253.
- The warning W0243 tells of themes that an app switches between where one leaves out tokens that another has, such as the spacing, which changes at the switch.
