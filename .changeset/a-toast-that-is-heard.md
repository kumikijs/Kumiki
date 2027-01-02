---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A toast is read aloud by a screen reader however soon it is shown: its text goes into a live region that is in the page from the start, and an `error` toast is read at once.

- The same holds of the `toast` tile, which is no live region itself any more. One that the program gives a `role` or an `aria-live` is left to itself.
- A second toast with the same text is read again, and a `toast` tile that was hidden is read as the page comes to show it.
- `toast` takes `dismiss`, the name of the button that closes it, which is at least 24×24 px now.
- An app that may show a toast has an element with the two regions in the page's body from the mount on, until the last such app is gone. A custom set of runtime parts that renders the `toast` tile without the effect needs `installAnnouncer` among its `builtins`.
