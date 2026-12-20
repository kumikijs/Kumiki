---
"@kumikijs/compiler": patch
---

A test mock's `delay(ms, outcome)` now holds `ms` to `Int`: `delay("2s", ok(()))`, `delay(true, ok(()))` or `delay(1.5, ok(()))` in `given.mocks` is E0201 at the milliseconds.

The milliseconds were never checked, so any value passed `check`, and since the runner never waits, the test ran the same whatever was written.

```
before: (no diagnostic)
after:  error E0201 type-mismatch: Expected Int but got Text
```
