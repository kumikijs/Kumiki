---
"@kumikijs/compiler": patch
---

A `bind=` on a call that binds nothing, such as `text(bind=email)` or `EmailField(bind=email)` over the program's own tile, is E0243 instead of being dropped without a word.
