---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A prop spelled `data-*` is written as that attribute, and `as` picks the element a container renders: `region(…) {as: "section", data-ready: true}`.

A `data-*` prop reached `$el` alone before, and still does. `as` takes `section`, `header`, `nav`, `main`, `footer`, `aside`, `article`, `output` or `div`, and another name written out is `E0201`. A `data-kumiki-*` prop, the runtime's own names, is the new `E0244`.
