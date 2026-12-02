---
"@kumikijs/runtime": patch
---

A `route.enter` or `route.leave` reducer that throws past its body no longer stops the other reducers on that event, or the move

When a reducer on a route event threw past its body, such as in the dispatch of what it emitted
or as a host's episode logger recorded it, the reducers after it on that event did not run for
that move. A throw on `route.enter` also skipped the move's scroll, and one on `route.leave` left
the move neither held nor made. Now every reducer on the event runs, the move is held or made as
it would have been, and what threw is handed on after that, as the one throw or one
`AggregateError` holding each.
