---
"@kumikijs/compiler": minor
"@kumikijs/runtime": patch
---

A `duration` over 2147483647 ms, about 24.8 days, is refused where it is written, instead of firing at once: `timer(3000000s)` ran every millisecond, and `debounce` and `retry=` did not wait.

An `exponential` retry whose wait grows past that limit, and a toast asked to stay longer, now wait for the longest time a browser's timer holds.
