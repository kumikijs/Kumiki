---
"@kumikijs/compiler": minor
---

A `parse` written where an `Option` of a refined type is held, such as `t.parse-int` into an `Option(Cents)`, is E0242, whose message asks for `Cents.parse(t)` instead.

`t.parse-int` reads `"-5"` as `Some(-5)`, since an `Int` carries no `positive`. A slot that holds an `Option(Cents)` checks the `Some`'s payload on every write, so that write rejected the reducer's whole batch at run time. `Cents.parse(t)` reads the same text as `None`, and its write goes through. Both spellings checked:

```
before: ok
after:  error E0242 parse-skips-refinement at 6:45: This parse reads its text as Int, but an Option(Cents) is required here, and Int does not carry the refinement "positive" of Cents, so it can answer Some for text that Cents refuses, and a Cents would hold a value its type refuses. Read it with Cents.parse, which answers None for that text
```

The check covers `T.parse(t)`, `t.parse-int` and `t.parse-float`, wherever a declared `Option(U)` reaches the reading, the fragment of a `.map` whose answers land there included. A value that is already an `Option(Int)` is not a reading, and its refinement is still judged when it is written. This refuses a form that used to pass, on purpose.
