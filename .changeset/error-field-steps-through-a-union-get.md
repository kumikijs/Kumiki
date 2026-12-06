---
"@kumikijs/compiler": patch
---

`error(field=…)` now steps through `.get` on a program's own union that names `Some` or `Ok`, as it does on an `Option` or `Result`, so with `type ReplyTo = Some(Text where email) | NoReply`, `error(field=reply.get)` shows the address's failure instead of being E0230 `"ReplyTo" has no fields`.

A union that names both `Some`/`None` and `Ok`/`Err` variants reads as neither and is still E0230 there, as is any other member step into a union.
