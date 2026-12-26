---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

A `reducer-test` with `given.mocks` can expect a panic and the `slots` and `effects` the app ends at, where that was `E0717`.

Both parts have to hold. After a panic the test now goes on as a running app does: the `app.error` reducers are told, and the effect's other reducers and the results still queued run. Without `mocks` a state beside `panic` is still `E0717`, whose message now says that a panicking reducer commits nothing.
