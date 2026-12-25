---
"@kumikijs/compiler": patch
---

`kumiki check` now warns (W0220) when it stops comparing two types before the comparison ends, instead of passing the value in silence.

Two different generics that each nest their argument deeper never finish being compared, so the checker follows a bounded number of levels. Past that it answered yes, and a mismatch behind it was let through with nothing said:

```
type G(T) = Leaf(T) | Node(G(List(T)))
type H(T) = Leaf(T) | Node(H(List(T)))
fn convert(g: G(Int)) -> H(Int) = g

before: ok
after:  warning W0220 unproven-type-match at 3:35: Cannot prove that G(Int) fits H(Int): they nest their type arguments deeper at every level, and comparing them stopped after 64 levels with no mismatch found
```

The program still builds. Branches or list items of two such types no longer have a common type, where they took the first one's. Two applications of one generic are compared by their arguments and never warn.
