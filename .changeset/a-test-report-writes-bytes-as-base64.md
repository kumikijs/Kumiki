---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

A failing test's report writes a `Bytes` as its base64 text and a non-finite `Float` as `NaN`, `Infinity` or `-Infinity`, where it used to print an object of byte indexes and `null`.
