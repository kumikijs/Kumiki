---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"kumiki": minor
---

What a host's provider answers an effect is read by the type the effect declares, so a value of another type no longer reaches a slot.

An answer that does not fit is an `.err` that names the effect and the place in the value. An `Option` and a union are read in the form the program holds them in and in that of JSON. An effect whose error is a `Text` now gets the text of what a provider throws instead of a `{message}`, and one whose error can say neither reports to `app.error` and the console without running a reducer.
