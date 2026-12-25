---
"@kumikijs/mcp": patch
"@kumikijs/cli": patch
"@kumikijs/compiler": patch
---

`kumiki_test`, `kumiki_smoke`, `kumiki_run_scenario` and `kumiki_auto_patch` calls made in parallel each report the program they were given, instead of the one that loaded last, and a call the client cancels does not hold up the others.
