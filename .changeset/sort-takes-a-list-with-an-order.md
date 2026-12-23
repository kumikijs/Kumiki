---
"@kumikijs/compiler": minor
---

`sort` on a list whose elements have no order, such as records, variants, `Bool`s or `Option`s, is E0201, as `<` on two of them and a `sort-by` key of their type already are.

It passed `check` and answered the list unchanged. `T is Ord` in its signature is now defined in stdlib.md: a number, `Text` or `Time`, or a `nominal` or a `where` over one. Order the rest with `sort-by`:

```
before: (no diagnostic), and rows.sort was rows
after:  E0201 ".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are Row — sort-by orders them by a key
```
