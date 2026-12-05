---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `for-all` over `Bytes` generates byte sequences, so a property every `Bytes` keeps now holds, and a failing one shrinks toward fewer bytes.

The generator built a `Bytes` as a text, so `Bytes.from-base64(b.show) == b` failed on its first case with the counterexample `{"b":""}`. A generated `Bytes` is now 0 to 50 bytes, each of any value from 0 to 255, so the empty `Bytes` and bytes that are not UTF-8 text are among them (docs/spec/testing.md). A failing case keeps a prefix of its bytes as it shrinks: none of them, its first half, or all but its last.
