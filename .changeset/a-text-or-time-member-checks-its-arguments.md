---
"@kumikijs/compiler": patch
---

An argument of a `Text` or `Time` member is checked against its parameter's type, so `"a-b".replace("-", 3)`, `t.plus("1")` and `t.diff(Duration.d(1))` are E0201.

Any value passed before, and ran as JavaScript coerces it: `t.plus("1")` appended a `1` to the instant's digits, and `t.diff(Duration.d(1))` was a `Duration` of some 56 years.

`starts-with`, `ends-with`, `contains`, `split`, `replace` and `format` take `Text`, `slice` takes `Int`, `plus` and `minus` take a `Duration`, and `diff` takes a `Time`.
