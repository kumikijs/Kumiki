---
"@kumikijs/compiler": minor
---

`$el` and `$event` in a reducer that something calls without them are now the error `E0245`, where they used to read as empty and store `undefined`.

A `ui.*` trigger carries both, and `app.error` and `route.error` carry `$event`. An effect's reducer names what it is handed in its trigger, `on=load.ok($value, $input)`, and every other reducer reads a slot. A reducer a `confirm` or a link's `prefetch` also names is held to that caller as well. `$route` in a route reducer that a tile's handler prop or a `confirm` also names is `E0119`.
