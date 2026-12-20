---
"@kumikijs/runtime": patch
---

Disposing an app now takes away the toasts it showed, and their timers with them, so `kumiki smoke` and `kumiki run` end when the run does rather than when a toast's time is up.
