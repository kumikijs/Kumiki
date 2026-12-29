---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A control with a one-way `value=` (a `radio`'s `selected`, an `editable`'s `text`) shows that value again once its event has been handled, so a change the reducer refused no longer stays on the page, and a control given no value keeps what the user gave it when another of its properties changes.
