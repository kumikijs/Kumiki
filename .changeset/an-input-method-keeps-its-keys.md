---
"@kumikijs/runtime": patch
---

A `ui.key` reducer no longer runs for the keys an input method takes, so the Enter that confirms a Japanese, Chinese or Korean word does not send the message that is still being written.
