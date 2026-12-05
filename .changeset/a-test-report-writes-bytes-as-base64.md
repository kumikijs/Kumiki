---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

A failing test's report and a scenario's `state` failure line write a `Bytes` as its base64 text and a non-finite `Float` as `NaN`, `Infinity` or `-Infinity`, where they used to print an object of byte indexes and `null`.
