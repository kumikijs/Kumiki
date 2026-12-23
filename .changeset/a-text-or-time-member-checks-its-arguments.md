---
"@kumikijs/compiler": patch
---

An argument of a `Text` or `Time` member is checked against its parameter's type, so `"a-b".replace("-", 3)`, `t.plus("1")` and `t.diff(Duration.d(1))` are E0201.

Before, any value passed `check` and ran as JavaScript coerces it: `t.plus("1")` appended a `1` to the instant's digits, and `t.diff(Duration.d(1))` was a `Duration` as long as the time since 1970, less a day.

`starts-with`, `ends-with`, `contains`, `split`, `replace` and `format` take `Text`, `slice` takes `Int`, `plus` and `minus` take a `Duration`, and `diff` takes a `Time`.

A `Time` member's answer, and `Duration.to-ms`, have the type stdlib.md gives them, so a call chained after one is checked as well: `t.plus(Duration.d(1)).plus("1")` is E0201 at the `"1"`, and `t.format("yyyy")` written to an `Int` slot is E0201.
