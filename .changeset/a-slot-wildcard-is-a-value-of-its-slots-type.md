---
"@kumikijs/compiler": patch
---

A `<slots.X>` in a reducer-test's `expect` is now held to the type of the place it is written, as slot `X`'s value written there would be, so one of another type is E0201 rather than a test that can never pass.

`effects: [persist(<slots.n>)]` on an effect declared `in=List(Int)`, with `n` an `Int`, or `slots: {n: <slots.xs>}` with `xs` a `List(Int)`, passed `check`, and the test failed whatever the reducer did. Each is now reported where the wildcard is written, and so is one written as a List item, a Set member, a map key or a record field where its slot's type does not go. `<any-id>` matches any value and is still held to no type.

```
before: (no diagnostic)
after:  error E0201 type-mismatch: Expected List(Int) but got Int
```
