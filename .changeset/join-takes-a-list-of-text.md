---
"@kumikijs/compiler": minor
---

`join` on a list whose elements are not `Text` is E0201, as `T is Text` in its signature says, and so is a separator that is not a `Text`.

It wrote each element as JavaScript does and not as `show` does, so a `List(Bytes)` joined to `104,105|121,111` and a list of records to `[object Object]`:

```
before: (no diagnostic)
after:  E0201 ".join" joins Text elements, but these are Bytes — map each to its text first, as .map($1.show).join(sep) does
```

A list of numbers is refused too, though its text was right: write `nums.map($1.show).join(",")`.
