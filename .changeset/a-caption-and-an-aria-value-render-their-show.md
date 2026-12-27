---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `check`'s or `radio`'s `label`, a `fieldset`'s `legend` and an ARIA value now render their value as `show` does, so a `Bytes` there is its base64 rather than nothing or `104,105`.

Before, a label or a legend kept only a number or a non-empty `Text`, so a `Bytes`, a `Bool` or a variant there rendered nothing, and an ARIA value was written with JavaScript's spelling of it: `104,105` for a `Bytes`, `[object Object]` for a variant. Each is now its `show`, as a tile's text is: `aGk=` for `Bytes.from-text("hi")`, a variant's tag, `(1, 2)` for a tuple. A `Bool` ARIA value is still the `true` / `false` ARIA reads, a `Text` or a number renders as it did, and a nullish ARIA value still writes no attribute. A label or a legend written at a user tile's call site, over the one its root renders, is shown the same way.

The values a tile's `$el` carries are unchanged: they are the values as written.
