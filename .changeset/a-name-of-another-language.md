---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/vite": patch
---

A misspelt tile, type, field or method, or one named as JavaScript, Rust or HTML names it (`.toUpperCase()`, `String`, `div`), is answered with the name it has in Kumiki, and `kumiki fix` writes it.

- `E0105`, `E0108`, `E0117` and `E0801`, and `E0103` for a variant tag, end with `did you mean "…"?`, or with what to write where no one name says it (`.any` is `.find(…).is-some`). The diagnostic carries the names in the new field `didYouMean`.
- `E0801` is `undef-method` in place of `unimplemented-method` and says `There is no method ".x"`. `$1` and `$2` in the arguments of an unknown method are no longer reported.
- A call of an unknown tile in a container (`column(checkbox(bind=done))`) is `E0105` at its name. It was a parse error with a named argument, and `E0128` without one.
