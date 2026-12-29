---
"@kumikijs/compiler": minor
"@kumikijs/cli": patch
"@kumikijs/vite": patch
"@kumikijs/mcp": patch
---

Built-in icons are drawn after `npm i kumiki`, `npm i -g kumiki`, `npx kumiki` and `npm i @kumikijs/vite`, without installing `@kumikijs/icons`, and where the set cannot be read `check`, `build` and the Vite plugin warn with the reason (W0228).

A project that installs `@kumikijs/icons` itself is still drawn with its own version, whose module runs only for a program that names a built-in icon. The MCP server's `kumiki_build`, `kumiki_smoke` and `kumiki_run_scenario` draw the built-in icons too, and its `kumiki_test` and `kumiki_auto_patch` no longer run that module. `resolveBuiltinIcons` of `@kumikijs/compiler/node` now takes the program's source before its path, and answers with the options `check` and `compile` take: the icons and their names, or `iconSetMissing`, the reason there are none.
