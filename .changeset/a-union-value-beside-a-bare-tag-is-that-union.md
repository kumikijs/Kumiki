---
"@kumikijs/compiler": patch
---

An `if`, a `match`, a `List` literal's items or a `Map` literal's keys or values that hold a program's own union's value beside a bare tag that union holds, such as `if b then pick else None` or `{"a": None, "b": pick}` with `pick` a `type Pick = Some(Int) | None`, are now values of that union, so their members are checked as the union's are (`(if b then pick else None).get-or(7, 9)` is E0213, as `pick.get-or(7, 9)` is) instead of the expression having no type and passing `check`.
