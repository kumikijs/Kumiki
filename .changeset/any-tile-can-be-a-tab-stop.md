---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

`tab-stop` says whether the Tab key stops at an element, so that tabs, menus and trees can follow the keyboard patterns of ARIA.

`tab-stop: true` has the Tab key stop at any element, such as the panel of a tab, and `tab-stop: false` has it pass a button by, which the arrows reach. Either has the element take `auto-focus`, a `focus` style, `ui.key`, `ui.focus` and `ui.blur`. A key pressed in an input element inside another, or in one with a `tab-stop`, raises `ui.key` for the inner one alone. A `tabindex`, which did nothing, is told of `tab-stop` in W0222, and so is an `auto-focus` on an element that takes no focus. `auto-focus` works on a `link`, a `details` and a `video` too.
