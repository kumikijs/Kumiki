---
"@kumikijs/compiler": minor
---

`$el` and `$event` in a `ui.*` reducer have the types the tile writes and the event adds, so a misspelt field is `E0108` and a value of another type `E0201`, where both used to pass `check`.

A select's `$event.value` has the type of its options' values, a slider's is a number, a check's `$event.checked` is a `Bool`, and a data prop has the type of what the tile's call sites write. The fields a test writes in `given.event` are held to the same record.
