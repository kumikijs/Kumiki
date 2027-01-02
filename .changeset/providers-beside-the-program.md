---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

`kumiki build`, `kumiki dev` and `kumiki smoke` read the providers of your own capabilities from `kumiki.providers.ts` next to the program, so an app that needs one no longer needs a Vite project around it.

The file exports by default an object of providers, as `mount` takes them. `kumiki check` warns of a provider whose capability is not registered (W0245), and of an effect on a registered capability that the file has no provider for (W0230). `kumiki build` warns of the latter also where there is no such file.
