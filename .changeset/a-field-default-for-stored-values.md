---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
"@kumikijs/vite": patch
---

A field of a `type` can carry a default, `starred: Bool = false`, that `Decoder.Json` reads for a value stored before the field was there.

A default the field's own predicate refuses is `E0249`. `kumiki check` warns with `W0229` when a program reads `storage.read`, `session.read` or `indexed.read` by a type and no reducer takes the read's `.err`: a value the type refuses then looks like none, and the next save replaces it. The `author` skill, the HTTP chapter and the example apps show a load whose failure is not saved over.
