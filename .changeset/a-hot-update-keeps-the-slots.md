---
"@kumikijs/cli": patch
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A hot update in `kumiki dev` now keeps the values of the app's slots with no modifier, so the page shows the values from before the save and goes on following clicks.

The dev client handed the new code the running app's slot object, but a
compiled module's tiles and reducers read the slot object the module made. So
after a hot update the page showed the slots' initial values, and clicks
changed the old object while the page stayed as it was. Now each slot with no
modifier that the new code still declares is copied, at the value it had, into
the new module's own slot object, unless the new code's refinement on the slot
refuses that value. A slot the new code adds starts at its initial value, and
one it no longer declares is dropped. `transient` and `volatile` slots start at
their initial values, as the spec gives: compiled code now marks a `transient`
slot in its slot table (`transient: true`), as it already marked a `volatile`
one.
