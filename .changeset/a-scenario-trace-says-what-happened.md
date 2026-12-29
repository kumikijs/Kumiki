---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
---

The MCP tool `kumiki_run_scenario` returns the slots each step changed, the effects it emitted with their input, and the page's text for a step that failed, as its description says.

It opens with the slots the app mounted with and what its `init` emitted. A `volatile` slot is left out, and `[volatile]` stands for a text one held, as in the episode log. The console's report of a refused write no longer quotes what a `volatile` slot refused. `runScenario` has the same on each step as `shown`, and `describeScenario` writes the trace.
