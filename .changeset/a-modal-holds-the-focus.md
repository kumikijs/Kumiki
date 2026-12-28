---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

An open `modal` takes the focus, keeps the user from the page behind it, asks to close on Escape, and gives the focus back as it closes.

It is a native `<dialog>` now, opened as a modal one, so a page style or a test that looks for `div[data-kumiki-tile="modal"]` has to drop the `div`. Escape and the backdrop run `onClose`, and the dialog stays until the program sets `open` to `false`. The dialog of the `confirm` effect works the same way. Toasts, and the panel of `kumiki dev`, stay within reach over an open dialog.
