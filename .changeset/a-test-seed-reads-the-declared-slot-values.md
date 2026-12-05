---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `reducer-test` or `tile-test` seed that reads a slot now reads the slot's declared value, not what the test run before it left.

`given.slots` was evaluated as an argument to the harness's reset, so it read the slot table as the previous test left it, and only then was the table reset. With `slot at : Text = ""`, a test seeding `at: "abcdef"` followed by one seeding `at: at + "x"` gave the second test `"abcdefx"`. A seed that read `route` in a run's first test threw `TypeError: Cannot read properties of undefined (reading 'hash')`, because no test had seeded the route yet.

The generated test now hands the seed to `resetLive` as a function, which the runtime calls after it has put every slot's declared value and the empty route in place (docs/spec/testing.md). The second test above reads `""` and seeds `"x"`, and a seed reading `route` reads the empty route. `resetLive` still takes a seed record as well.
