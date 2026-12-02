---
"@kumikijs/cli": patch
---

A hot update in `kumiki dev` now keeps the app's slots, so the page shows the values from before the save and goes on following clicks.

The dev client handed the new code the running app's slot object, but a
compiled module's tiles and reducers read the slot object the module made. So
after a hot update the page showed the slots' initial values, and clicks
changed the old object while the page stayed as it was. Now each slot the new
code still declares is copied, at the value it had, into the new module's own
slot object. A slot the new code adds starts at its initial value, and one it
no longer declares is dropped.
