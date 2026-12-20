---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

Replay now runs every reducer an `ssr.hydrate` bootstrap's `app.init` results reached, handing each the emit's input as `$2`.

It used to run only the bootstrap's first reducer and the chain it started, on `$1` alone. A second reducer on the same result, the reducers of a second `app.init` effect, and the reducer `app.http` names for a failed result's status after that result's own `.err` reducers never ran, so an `episode-test` with `slots-equal: from-log` over such a bootstrap failed on a slot mismatch.

`kumiki replay` also reports an `app.init` emit the log recorded no result for, and an `app.init` result it hands to no reducer because the log does not show the entry reducer's result among them, as `app.init results missing:` and `app.init results not replayed:`, which an `episode-test` fails on; and an `app.init` `err` no reducer takes is an unhandled error, as the server pass reported it.

The episode log now says which emit an `effect-end` or an `effect-cancel` answers, as `answers`, when two emits of one effect settle out of start order, and replay pairs each outcome with that emit's input; an older log, which never says, pairs each outcome with the earliest emit of its effect still waiting.
