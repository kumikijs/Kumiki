---
"@kumikijs/compiler": patch
---

A test's `given.event` `type` is now read as a reducer's trigger reads it: `type: app.error` and `type: tile.mount(Card)` parse, a name the trigger grammar does not have, such as `type: ui.clik`, is the parse error `on=` gives for it, and the tile of `tile.mount(Card)` is a reference that `kumiki refs` lists and `kumiki rename` rewrites

Before, `type` was parsed as an expression. `app` and `tile` are keywords there, so
`type: app.error` and `type: tile.mount(Card)` were parse errors, while any name the
expression parser accepted passed: `type: ui.clik` checked `ok` and its test ran.

`type` names the event alone. The trigger's arguments say what it is aimed at and
what it binds, and a test aims a ui event or a timer with `target` and binds nothing,
so `type: ui.click(B)`, `type: persist.err($e, _)` and `type: timer(1s)` are parse
errors that name the form to write. A tile or route event's argument is part of its
name, so `tile.mount(Card)` and `route.enter("/")` keep it and may leave it out. A
tile that `tile.mount(…)` names and the program does not have is E0105, as a
`target` is.
