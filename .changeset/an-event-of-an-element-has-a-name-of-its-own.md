---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"kumiki": minor
---

`events` of `defineKumikiElement` can give the event of a capability a name of its own, as in `events: { "telemetry.track": "track" }`, which Vue, React and Svelte can listen to in the markup.

A capability or a slot that the app does not have, and a name that two events have, are reported on the console when the element is defined.
