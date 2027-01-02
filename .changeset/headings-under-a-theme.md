---
"@kumikijs/runtime": minor
---

The levels of a `heading` have different sizes under a `theme`, as they do without one, and a theme without `typography.size` leaves them as they are.

- `typography.size.xl` is the size of level 1, and `typography.size.lg` that of level 2. Levels 3 to 6 follow the size of the text around them. A level whose size the theme leaves out is not larger than the one above it.
- The space below a heading is 12px under a theme too. It was 8px.
