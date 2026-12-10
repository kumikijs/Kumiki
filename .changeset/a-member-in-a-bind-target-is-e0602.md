---
"@kumikijs/compiler": patch
---

A stdlib member written as a step of a `bind=` target, such as `input(bind=count.show)`, is now E0602, as the same step on the left of `:=` is, instead of turning the bound slot into a record.

A bind target's steps are an assignment's: a field, `.get` where it unwraps, and an index (docs/spec/forms.md). A member written without parentheses was walked into the bind path as a field, so typing `7` into `input(bind=count.show)` on an `Int` slot left `count` holding `{"show": "7"}`, and `check` and `build` both passed:

```
before: ok
after:  error E0602 unassignable-member at 2:30: Cannot bind through ".show": it is a member of "Int", not a field
```

The message is the one `count.show := v` gives, with `bind` for `assign`, and a member on a union gets the union's. Only the first step that names no place, a member, a call or an index, is reported, and that E0602 is the one report at the target: `input(bind=title.split)` no longer adds the read's E0213 or the input's E0226 beside it. A name the receiver does not have stays the read's E0108.
