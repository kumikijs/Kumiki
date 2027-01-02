---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"kumiki": minor
---

An attribute of a `defineKumikiElement` element becomes a value of its slot's type, and a removed one puts the slot back to its initial value.

Without a `parse`, `count="7"` is `7` in an `Int`, an empty attribute is `true` in a `Bool`, and a text that is no value of the type is read as JSON. An attribute whose value the slot cannot hold, `NaN` among them, leaves the slot as it was, and the console names both. `parse` is called with the text alone, and no longer with `null` for an attribute that was removed.
