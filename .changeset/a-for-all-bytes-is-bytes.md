---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `for-all` over `Bytes` generates byte sequences rather than texts, so a property that holds for every `Bytes`, such as `Bytes.from-base64(b.show) == b`, passes, and a failing one shrinks toward a shorter prefix of its bytes.

The generator built a `Bytes` as a text, so `Bytes.from-base64(b.show) == b` failed on its first case with the counterexample `{"b":""}`. A generated `Bytes` is now 0 to 50 bytes, each of any value from 0 to 255, so the empty `Bytes` and bytes that are not UTF-8 text are among them (docs/spec/testing.md). A failing case shrinks through prefixes of its bytes, at each step none of them, its first half, or all but its last, and keeps the bytes it was generated with.
