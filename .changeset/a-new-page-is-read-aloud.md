---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

A move to another page of the app is read aloud by a screen reader, and the next Tab starts at the top of the new page.

A browser reads the title of a page that it loads, and not that of a page that an app draws, so such a move was silent and left the focus on nothing. The `title` of the page is read now, or its first `heading` where the title stays the same. Where the parent page of a nested route stays, the next Tab starts at the child. An input element or a button that is on both pages keeps the focus, and `auto-focus` and a `modal` are given it as before. A change of the query alone is not read, nor is a `navigate-replace` from a field that the user stays in. An app with more than one page carries about 1.3 KB more (gzip), or half of that where it shows toasts.
