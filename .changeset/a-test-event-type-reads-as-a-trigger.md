---
"@kumikijs/compiler": patch
---

A test's `given.event` `type` is now read as a reducer's trigger reads it, so `type: app.error` and `type: tile.mount(Card)` parse and a misspelt `type: ui.clik` is refused.

Before, `type` was parsed as an expression. `app` and `tile` are keywords there, so
`type: app.error` and `type: tile.mount(Card)` were parse errors, while any name the
expression parser accepted passed: `type: ui.clik` checked `ok` and its test ran.

An event name under `ui`, `app`, `tile` or `route` that the trigger grammar does not
have is the parse error `on=` gives for it, and an effect's outcome stays E0104 /
E0108. `type` names the event alone. The trigger's arguments say what it is aimed at
and what it binds, and a test aims a ui event or a timer with `target` and binds
nothing, so `type: ui.click(B)`, `type: persist.err($e, _)` and `type: timer(1s)` are
parse errors that name the form to write. A tile or route event's argument is part of
its name, so `tile.mount(Card)` and `route.enter("/")` keep it and may leave it out.
Whatever else names no event, such as `type: click`, the shorthand `{type}`,
`type: timer.tick` or `type: (ui.clik)`, is a parse error at it that lists the forms
`type` takes; `null`
and a wildcard are reported as they are anywhere. The tile of `tile.mount(Card)` is a
reference that `kumiki refs` lists and `kumiki rename` rewrites, and a tile there that
the program does not define, a built-in one included, is E0105.
