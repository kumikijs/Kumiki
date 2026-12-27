---
"@kumikijs/compiler": patch
---

A `class`, `id`, `role`, `test-id` or `style` written on a user tile has to be of the type it has on a builtin, so `Row {id: t.id}` with an `Int` id, which used to pass, is now E0201: write `t.id.show`.
