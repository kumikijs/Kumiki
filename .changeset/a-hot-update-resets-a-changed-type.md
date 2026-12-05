---
"@kumikijs/cli": patch
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
"@kumikijs/vite": patch
---

A hot update in `kumiki dev` now starts a slot whose type the save changed at its initial value, instead of keeping a value the new code may not read.

A hot update kept a slot's value by its name alone. When a save changed the
slot's type (a union's variants, a record's fields, the type an alias stands
for), the old value came back: a `match` over a renamed variant panicked, and
each later save copied the same value again. `kumiki dev` now compiles each
slot with a key of its type, every type name in it expanded, and a hot update
starts a slot whose key changed at its initial value. The Vite plugin gives the
keys only under its new `slotTypeKeys` option, which `kumiki dev` turns on.
