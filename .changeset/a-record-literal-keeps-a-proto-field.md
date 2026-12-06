---
"@kumikijs/compiler": patch
---

A record literal now keeps a field named `__proto__` as a field, so reading it, `show` and `==` all see it.
