---
"@kumikijs/runtime": patch
"@kumikijs/compiler": patch
---

A test now hands a `route.enter`, `route.leave` or `route.error` reducer the route it seeds as `$route`, or the empty route when it seeds none, instead of leaving `$route` unbound.

`$route` is the `route` slot as seeded, with the empty route's values for the fields a seed leaves out, as the live runtime hands such a reducer the current route. This holds in a `reducer-test` with or without `mocks` and for `run-reducer` in a `property-test`. A reducer on any other trigger is still handed no `$route`.
