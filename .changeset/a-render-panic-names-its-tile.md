---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

The episode log names the tile a render panic is attributed to, and `kumiki replay` reports the render panics a log holds.

A `panic` step of a render carries `tile`, the route target the panic escaped or the tile its boundary's fallback was told, where `location` said only `render`. The dev server's overlay and timeline show it. A replay renders nothing, so it printed nothing of such a step; the episode's trace now ends with a line for each, and the exit code is unchanged.
