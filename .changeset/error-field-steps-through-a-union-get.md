---
"@kumikijs/compiler": patch
---

`error(field=…)` now steps through `.get` on a program's own union that reads as an `Option` or a `Result`, as it does on that type, so with `type ReplyTo = Some(Text where email) | None`, `error(field=reply.get)` shows the address's failure instead of being E0230 `"ReplyTo" has no fields`.

Any other member step into a union is still E0230 there, and `.get` on a union that reads as neither is E0108, since such a union has no `.get`.
