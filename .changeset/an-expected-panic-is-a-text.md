---
"@kumikijs/compiler": patch
---

A reducer-test's `expect.panic` that is not a `Text`, such as `panic: 5`, is now E0201 rather than a test that passes on any panic message holding that value's text.
