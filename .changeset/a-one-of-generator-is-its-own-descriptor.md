---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

The `GenDesc` a `property-test` generates from describes a `one-of` as a descriptor of its own, `{t: "OneOf", values}`, in place of a `oneOf` field on `Int`, `Float` and `Text`.

A descriptor now says one thing: a range, a length or a list of values. `@kumikijs/compiler` exports `refineGenerator`, which narrows a descriptor by every refinement on a type at once, in place of `applyRefine`, which took them one at a time and could not tell a `one-of` which bounds came before it. What a `property-test` generates and shrinks to is unchanged.
