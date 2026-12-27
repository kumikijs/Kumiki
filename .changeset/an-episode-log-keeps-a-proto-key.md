---
"@kumikijs/compiler": patch
---

An episode-test keeps a key named `__proto__` in the values it reads from its log, so `slots-equal: from-log` and a `from-log` effect mock see the key the log recorded.
