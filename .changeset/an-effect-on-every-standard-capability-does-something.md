---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/vite": minor
---

An effect of the program's own on `clipboard.write`, `geo.read`, `nav.*`, `log.write` or `notification.show` now works without a host provider, and `check` warns of an effect on a standard capability that only a host can answer.
