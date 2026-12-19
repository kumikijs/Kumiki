---
"@kumikijs/compiler": patch
---

An `if`, a `match` or a `List` literal that holds a program's own union's value beside a bare tag that union holds, such as `if b then pick else None` with `pick` a `type Pick = Some(Int) | None`, is now a value of that union, so its members are checked as the union's are (`(if b then pick else None).get-or(7, 9)` is E0213, as `pick.get-or(7, 9)` is) instead of the expression having no type and passing `check`.
