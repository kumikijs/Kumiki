---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

A `reducer-test` with `given.mocks` can expect a panic and the `slots` and `effects` the reducers before it left, where that was `E0717`.

Both parts have to hold. Without `mocks` a state beside `panic` is still `E0717`, whose message now says that a panicking reducer commits nothing.
