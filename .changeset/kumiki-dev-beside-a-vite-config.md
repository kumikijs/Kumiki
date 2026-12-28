---
"@kumikijs/cli": patch
"@kumikijs/vite": patch
---

`kumiki dev` runs an app beside a `vite.config` that already uses `@kumikijs/vite`, instead of failing with a lex error because the app was compiled twice.

A Vite configuration can have several `kumiki()` plugins: the first compiles every app, by the options of all of them. Where two give the same option, the later one's holds, and the runtime is inlined only if each says `bundle: true`. `kumiki dev` applies the options of the project's plugin this way, but for `bundle` and `base`, which it decides itself.

A project whose `@kumikijs/runtime` is of a release older than the plugin gets the plugin's own copy, with a warning to update it.
