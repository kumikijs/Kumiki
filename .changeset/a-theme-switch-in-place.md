---
"@kumikijs/runtime": patch
---

Switching the theme keeps every element of the page, so a scroll position, an open `details`, a playing `video`, a running animation and a text its slot has refused are no longer lost.

The elements are given the look of the new theme in place, its icons and its messages included. A text that is typed in a control also stays when only what is around the control is drawn again, and a control whose `placeholder` or `accept` becomes empty has no such attribute any more.
