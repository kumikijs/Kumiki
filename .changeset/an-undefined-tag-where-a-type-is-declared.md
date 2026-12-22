---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

A tag no union declares, written where a type that is not a union is expected (`n := Nope` into an `Int` slot), is now E0116 `undef-variant` with its did-you-mean, as it already is where no type is declared, instead of an E0201 (E0202 as an `emit` argument) that named the type and offered no suggestion.

A slot's initial value, an assignment, a `fn`'s argument and result, a record field, a list item, an `Option(Int)`'s payload, an `if` branch, a tile's input, `aria-label` / `alt`, a `map-request`'s `decode`, a test's slot value, a mock outcome and a reducer-test's `delay`, among others, were all reported against the declared type, which names no tags:

```
before: error E0201 type-mismatch at 2:38: Expected Int but got variant "Nope"
after:  error E0116 undef-variant at 2:38: Reference to undefined variant "Nope" — did you mean "None"?
```

An `emit` argument, reported as E0202, is E0116 as well. The report carries the declared type as `untaggedType`, and `kumiki fix` reads it to leave the tag unpatched (`e0116-tag-in-untagged-type`): no tag fits that type, so any tag written there would be an E0201. A tag some union declares keeps its E0201 (`n := Idle`), and a tag no union declares where a union is declared keeps its E0216, whose `kumiki fix` suggests against that union's tags. One mistake is still one diagnostic.

A tile's name, or another definition's, written as a value is E0116 `undef-variant` with no tag suggested for it, and `kumiki fix` leaves it unpatched (`e0116-names-a-definition`): the name is spelled right, and a tag close to it names something else.
