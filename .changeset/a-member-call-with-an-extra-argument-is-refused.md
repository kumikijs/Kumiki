---
"@kumikijs/compiler": minor
---

A standard library member called with more arguments than its signature lists is E0213, as one called with fewer is, and so is `slice()` with none.

The extra argument was dropped without a word: `xs.push(1, "a")` pushed the `1`, and `m.insert("k", 1, "x")` lost the `"x"`. Each member is now held to the count its signature gives on its own receiver, `x.show(1)` included.

`slice(start)` keeps running to the end, on a `Text` as on a `List`, and stdlib.md says so for both. `t.slice()` read as `t.slice(0)`; write that, or `t`.
