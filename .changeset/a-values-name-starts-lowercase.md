---
"@kumikijs/compiler": minor
---

A `slot`, a `fn`, a `fn` parameter, a `let`, a `for` variable or a `for-all` name that starts with a capital letter is E0130 where it is declared, instead of being read as the variant of that name.

A capitalised name in an expression is a variant. With `type S = A | B`, `fn f(A: Int) -> S = A` answered the variant `A` for every argument and passed `check`; where no union has the tag, each read was an E0116 that did not name the cause. Start the name with a lowercase letter.
