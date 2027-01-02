---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

A `cap=` that names no capability is E0302 at the `effect`, with the nearest name, and `kumiki fix` corrects it. It was reported as one that `app.caps` lacks, and only where the effect was emitted.

E0302 stands at the name it is about, in `app.caps` too. A capability that is neither standard nor in `kumiki.caps.json` is now reported on an effect that nothing emits.
