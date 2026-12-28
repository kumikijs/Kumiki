---
"@kumikijs/runtime": patch
---

`onClose` of a `drawer` and a `popover` runs when the user clicks outside or presses Escape, and no longer for a click on an empty place inside a `drawer`.

With several open, Escape is for the one that opened last. The click that opens one does not close it, and the control that toggles one closes it without its `onClose`. A press that begins inside a surface and ends outside, as when a text is selected, closes nothing, which holds for the backdrop of a `modal` too.
