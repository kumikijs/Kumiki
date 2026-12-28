---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/vite": minor
---

A page built with the Vite plugin ships only the parts of the runtime its apps use, as `kumiki build --bundle` does, instead of the whole runtime — a counter's JavaScript drops from 53.1 KB to 14.7 KB gzipped.

A compiled app carries those parts as `AppShape.runtime`, and `mount`, `hydrate` and `defineKumikiElement` start it with them. The plugin defines `__KUMIKI_FULL_RUNTIME__` as `false`, so an `AppShape` it did not compile is refused by `mount` in such a page unless the project defines it as `true`. A host renderer that renders a built-in tile the app does not have itself now has to pass that tile's renderer in `tiles` too, and `mount` takes the other parts such a tile can need, such as `motion` for a `transition`, as options; it says which one is missing.

`@kumikijs/runtime` gains the entry points `./parts` and `./stdlib` and is published as one file per module, its self-contained build staying at `./bundle`. `compile()` gains `runtimeParts`, which emits a module that imports from the two.
