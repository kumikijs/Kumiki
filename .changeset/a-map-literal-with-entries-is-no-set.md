---
"@kumikijs/compiler": patch
---

A map literal with entries written where a `Set` is declared is now E0201 instead of being stored in the Set as it is.

`{}` is the empty Set as well as the empty Map, and the check that lets it through let every map literal through:

```kumiki
slot tags : Set(Text) = ["x"]
tags := tags.union({"a": 5})   # before: ok, and the Set held "a": 5
                               # after:  E0201 Expected Set(Text) but got Map(Text, Int)
```

A Set stored that way was not equal to a Set of the same members. Write its members as a list literal, `["a"]`.
