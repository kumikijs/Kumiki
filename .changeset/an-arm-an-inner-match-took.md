---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

E0209 and E0208 for an arm that an inner `match` took from the one around it name both matches and say how to close the inner one off, and `kumiki fix` writes the brackets.

They said that the variant was misspelt or missing from the union. `kumiki fix app.kumiki W0219` writes the same brackets where the arm could never be reached. Beside such an arm, the outer `match` is no longer said to lack it.
