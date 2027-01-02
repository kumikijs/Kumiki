---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

`ui.key` takes the keys to run on, as in `on=ui.key(Message, "Enter")` or `"mod+s"`, in place of what the browser does with them, and its `$event` has `shift`, `ctrl`, `alt` and `meta`.

`E0251` reports a key that is written another way, and `kumiki fix` rewrites it. A `key` step of a scenario writes its key the same way, so `"Shift+Enter"` is now `"shift+Enter"`. `kumiki smoke` presses the keys that reducers name.
