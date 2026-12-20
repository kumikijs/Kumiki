---
"@kumikijs/cli": patch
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

A panic in a reducer-test's `given`, or in the `expect` of a tile-test or an episode-test, is still a throw in the test's body, on an `error:` line. A throw that is not a panic, in the reducer or in an `expect`, keeps its kind with or without `given.mocks`. `testing.md` states the rule, in both language tracks.

`kumiki fix --auto-patch` and the MCP `kumiki_auto_patch` tool skip a test whose `expect` panicked with `reason: expect-panicked`, since there is no expected value to patch toward.
