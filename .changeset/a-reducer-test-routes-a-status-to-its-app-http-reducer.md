---
"@kumikijs/runtime": patch
---

A reducer-test now hands a mocked `err` whose status `app.http` routes (`on-401` / `on-403` / `on-5xx`) to the reducer it names, as a mount does, instead of failing it as an unhandled effect error.

The reducer runs after the effect's own `.err` reducers, with the same `$1` and `$2`, and the effects it emits are the test's expected effects. A mocked `err` that neither an `.err` reducer nor such a reducer takes still fails the test as unhandled.
