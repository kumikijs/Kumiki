---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

The spec's recipes for an optimistic update, a password confirmation and a search as you type work when they are copied.

The optimistic update did not compile and, once repaired, sent an empty text, because the draft was cleared before the request read it. A save that fails now stays in the list with a button that sends it again. The password confirmation compared the two fields only when the second one was edited, so different passwords went through after a change to the first. Both are now working examples that the spec links. The search showed the answer to an older text when that answer came last.
