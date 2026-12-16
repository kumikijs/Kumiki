---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A reducer-test whose `expect` panics as it is evaluated fails at `diff at: (expect)`, with the expectation's panic, instead of as a bare `error:` line that reads as the reducer's.

An `expect` is an expression, and evaluating it can panic: `[""][1]` indexes past the end of a list, and `kumiki check` cannot rule that out. The runner let that panic out as a throw in the test's body, so `kumiki test` printed only its message:

```
FAIL  panics (0ms)
  error:    x
```

That line names neither the reducer nor the expectation. The test now fails on the expectation itself, whatever the reducer did, with or without `given.mocks`:

```
FAIL  panics (0ms)
  expected: an expect that evaluates
  actual:   panic: "x"
  diff at:  (expect)
```

A panic in `given`, or in a tile-test's `expect`, is still a throw in the test's body, on an `error:` line, and anything but a panic in an `expect` keeps its kind. `testing.md` states the rule, in both language tracks.
