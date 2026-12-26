---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
---

A scenario step reports what the app throws while its action runs as an `error:`, so `action failed:` now always means the action never ran.

A throw that escaped the app under a `{dispatch}` or a `{navigate}` was reported as a failed action, which reads as a mistake in the scenario. It is in the step's `errors` as `<action> threw: <message>`, where `errorIncludes` can claim it by the message. A `{navigate}` to another origin is a failed action, named as such.
