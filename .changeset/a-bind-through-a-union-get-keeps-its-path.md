---
"@kumikijs/compiler": patch
---

A write through `.get` on a program's own union that reads as an `Option` or a `Result` is now held only to the refinements at or below its path, as it is on that type, so with `type Draft = Some(Post) | None`, `input(bind=draft.get.title)` takes a title while the `body` beside it is still empty instead of refusing it.

`error(field=…)` through such a union likewise shows only the failure at or below its path: `error(field=draft.get.title)` no longer shows the `body`'s, `.get` on a `Result`-like union no longer shows its `Err` payload's, and `tags.get[0]` no longer shows another element's.
