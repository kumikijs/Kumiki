---
"@kumikijs/compiler": patch
---

E0201 now says so when a union refuses a value because the variant spelt like the value's type is not that type.

An alternative of a union is always a variant, so `Time | Unset` is two tags with no payload. An author who meant "a Time, or nothing" got a message that contradicted itself:

```
before: Expected Time | Unset but got Time
after:  Expected Time | Unset but got Time: "Time" in this union is a variant with no payload, not the type Time — to hold a value of that type, give the variant a payload, as in OfTime(Time), or use Option(Time)
```

It is said of a variant spelt like a primitive and of one spelt like a declared type (`Todo | Nothing`), on E0202 for an `emit` argument, on E0216 for a tag of such a declared type, and for a `{}`. A tag written in quotes (`"Unset"`) is told to drop them. `Option(…)` is offered where the union has one other bare tag.
