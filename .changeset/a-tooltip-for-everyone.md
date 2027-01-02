---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A `tooltip` shows its text on the focus of the keyboard as on the pointer, at its `placement`, in the colors of the theme, and a screen reader reads it as the description of the control.

- The text is an element of its own beside the control, in the served page too, and no longer the `title` of the element around it.
- Escape hides it, and the pointer may go over to it.
- Around something that is no control, as an icon, or a control that is disabled, the `tooltip` takes the focus itself.
