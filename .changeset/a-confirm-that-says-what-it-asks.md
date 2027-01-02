---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

`confirm` takes the texts of its two buttons and a value, which a reducer on `confirm.answer(name)` reads with its type, and its dialog follows the theme.

- `yes` and `no` are the texts of the buttons, and `value` is handed to the reducer that `onYes` or `onNo` names. A reducer that only an answer runs is written `on=confirm.answer`, with a name for the value where it reads it, so what was asked about needs no slot. `on=ui.click(_)` still works for one that reads nothing.
- A `confirm` without a `value` that names a reducer reading one is E0214, values of two types for one reducer are E0201, and a reducer on `confirm.answer` that no `confirm` names is the new warning W0242.
- A reducer that a tile's handler or a `confirm` runs by its name, and that reads what its own trigger hands over, as `on=load.ok(value)` does, is E0245: nothing hands it over there, and it read `undefined`.
- The dialog is an `alertdialog` that its title names and its message describes. "No" has the focus as it opens, so a second Enter confirms nothing.
