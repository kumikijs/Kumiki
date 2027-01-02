---
"@kumikijs/compiler": minor
---

A member written on a negative literal is read of the negative number: `-5.abs` is `5` and `-2.5.round` is `-2`, where the sign was applied after the member.

`-x.abs` on a name still negates what the member gives. The language chapter of the spec has a table with the precedence of every operator.
