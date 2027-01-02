---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

`kumiki fix --auto-patch` changes only what the failed test uses, and proposes a repair only when the test passes with it.

A value is looked for in the definition the test is of, and then in those it refers to, no longer in the whole program. When a repair does not make the test pass, the next one is tried, and when none does, each is printed with the reason. In the answer of `kumiki_auto_patch`, a patch has its `changes`, the lines written in place of which, and `refused` holds the other patches that were tried.
