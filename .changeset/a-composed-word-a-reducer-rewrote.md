---
"@kumikijs/runtime": patch
---

A field shows what a reducer wrote while an input method was composing a word in it, once the word is composed.

The field kept the word as it was composed, with no message, until the next key or render. This held for a field with a `bind`. A value that the slot refuses while a word is composed also holds back a submit made by an Enter that the input method leaves to the page.
