---
"@kumikijs/runtime": patch
---

A style prop that changes to a value CSS does not read (`color`, `size`, `weight`, `style: {…}`) no longer leaves the value before it on the element, and a served page leaves out a value that would add declarations of its own.

A computed value such as `"400; position: fixed"` was joined into the served `style` attribute as it was, where a mount refuses it.
