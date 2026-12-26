---
"@kumikijs/compiler": minor
---

The exported `Refinement` type names its predicate as a `RefinementPred`, the union of the predicates the language registers, in place of any `string`.

A tool that builds a refinement by hand now gets a type error for a predicate the compiler has no check for. A `.kumiki` source is read as before: an unregistered name in a `where` is a parse error.
