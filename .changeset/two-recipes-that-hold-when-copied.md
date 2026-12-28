---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

The spec's recipes for an optimistic update and for a password confirmation work when they are copied.

The optimistic update did not compile and, once repaired, sent an empty text, because the draft was cleared before the request read it. The password confirmation compared the two fields only when the second one was edited, so different passwords went through after a change to the first. Both are now working examples that the spec links.
