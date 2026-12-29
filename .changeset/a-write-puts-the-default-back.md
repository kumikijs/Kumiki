---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

A reducer can put a slot or a record field back to its declared default even where the type's rules refuse it, so one submit adds an item and clears the form.

`title := ""` on `slot title : Text where nonempty = ""` used to discard the whole batch, and the item was not added either. A value put back still fails its rules: `error(field=…)` shows its message and the form is not submitted. A record's fields are judged one by one, so a reducer can also fill in one field while the others are empty, and a `bind` follows a field emptied by hand. A write of what the slot already holds also reaches the field, so a Clear button empties one that shows a text its rules refused. `check` reports a literal that a slot's rules can only refuse, as the new error `E0247`.
