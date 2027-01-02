---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"kumiki": minor
---

A page gives the app it mounts data, writes its slots later, and is told when the app changes one: `mount(app, el, { slots, onSlots })` and `setSlots`, `setSlot`, `getSlot` and `slots` on what it returns.

- `slots` are there before `init` and `app.start`, in `renderToString` too. `onSlots` has a function for each slot that the page follows, called with the value each time the app has changed it, and not for what the page writes itself.
- A value is read by the type of its slot, as the answer of a provider is: `null` is an `Option` without a value, and `"Dark"` a variant of that name. One of another type is not written, and the console says why.
- `slotEvents: { count: "count-change" }` in the options of `defineKumikiElement` has the element fire an event when the app changes a slot, so that it can be a controlled field in React, Vue and Svelte.
- An element that is out of the page has no slot values, and a write to it is held until it is back, as one before it was first added is.
