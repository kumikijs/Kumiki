---
"@kumikijs/runtime": minor
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/vite": minor
---

A layout given by a breakpoint map follows the window as it is resized or rotated and is right in a server-rendered page before its script runs, and the new `hidden` prop shows a tile at some widths and not at others.

A map is written as `@media` rules and no longer as the inline style of the width the tile was drawn at. `hidden` is a `Bool`, or a map with one for each breakpoint, on every tile but `modal`, `drawer` and `popover`. A user tile's own data prop of that name is now held to a `Bool` as well.
