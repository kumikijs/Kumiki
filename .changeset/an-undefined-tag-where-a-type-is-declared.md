---
"@kumikijs/compiler": patch
---

A tag no union declares, written where a type that is no union is declared, is now E0116 `undef-variant` with its did-you-mean, as it is where no type is declared, instead of an E0201 that named the type and lost the suggestion.

`n := Nope` into an `Int` slot, `twice(Nope)`, a record field, a list item, an `Option(Int)`'s payload, a tile's input, a fn's result, a test's slot value and a mock outcome were all reported against the declared type, which names no tags:

```
before: error E0201 type-mismatch at 2:38: Expected Int but got variant "Nope"
after:  error E0116 undef-variant at 2:38: Reference to undefined variant "Nope" — did you mean "None"?
```

An `emit` argument was the same E0202. A tag some union declares keeps its E0201 (`n := Idle`), and a tag no union declares where a union is declared keeps its E0216, whose `kumiki fix` suggests against that union's tags. One mistake is still one diagnostic.
