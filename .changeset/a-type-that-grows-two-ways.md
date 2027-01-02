---
"@kumikijs/compiler": patch
---

`kumiki check` answers E0803 for a refinement in a generic that applies itself to a growing argument in two places, where it ran out of memory, and for one in a `Decoder.Json(T)`, where `kumiki build` failed with an internal error.
