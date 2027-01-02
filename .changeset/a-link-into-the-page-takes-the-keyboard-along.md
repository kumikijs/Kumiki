---
"@kumikijs/runtime": minor
---

After a link or a `navigate` to a place in the page (`#main`), the next Tab starts at that element, and an element that takes the focus gets it.

It scrolled there only, so a link that skips the navigation left a user of the keyboard at the top of the page. The element shows no focus ring unless it is a control, and has no `tabindex` afterwards.
