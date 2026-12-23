---
"@kumikijs/compiler": minor
---

`sort` on a list whose elements have no order, such as records, variants, `Bool`s or `Option`s, is E0201, as `<` on two of them and a `sort-by` key of their type already are; a list of `Bool`s, `Bytes`, `List`s or tuples came back in the order of its elements' text, and needs a `sort-by` now.

It passed `check` for any list, and answered records, variants, `Option`s, `Map`s and `Set`s unchanged. `T is Ord` in its signature is now defined in stdlib.md: a number, `Text` or `Time`, or a `nominal` or a `where` over one. Order the rest with `sort-by`, such as `flags.sort-by(if $1 then 1 else 0)` for `Bool`s:

```
before: (no diagnostic), and rows.sort was rows
after:  E0201 ".sort" orders its elements as "<" does, which needs a number, Text or Time, but these are Row — sort-by orders them by a key
```
