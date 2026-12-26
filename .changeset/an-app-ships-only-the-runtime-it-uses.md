---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

An app built by `kumiki build` no longer ships the runtime code for effects, animations, themes, page metadata, page events and keyed lists it does not use: a counter's `--bundle` output drops from 25 KB to 14 KB gzipped.

`@kumikijs/runtime` no longer exports `_stdlibCore`, whose functions are all on `_stdlib`, and `@kumikijs/compiler` exports `RUNTIME_MODULE_IMPORTS` and `CORE_PARTS` in place of `EFFECT_HANDLERS_SHARED` and `PER_TILE_FAMILY_SHARED`.
