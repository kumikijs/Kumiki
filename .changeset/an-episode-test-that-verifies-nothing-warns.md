---
"@kumikijs/compiler": minor
---

`kumiki check` warns (W0221) on an `episode-test` whose `expect` compares nothing, since such a test passes whatever the replay does.

`expect = {}` and `expect = {slots-equal: {}}` replay the log and then hold it to nothing: no slot, no panic, no failed effect. Both are still accepted. `slots-equal: from-log`, a `slots-equal` that names a slot, `no-panics: true` and `no-errors: true` each compare something, so none of them warns.
