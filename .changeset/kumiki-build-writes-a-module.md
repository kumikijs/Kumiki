---
"@kumikijs/cli": minor
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/mcp": patch
"@kumikijs/vite": patch
---

`kumiki build --module` writes the app as a module that mounts nothing by itself, with its types, for a Next.js project, another bundler, or a page no tool builds to import.

The module works with what a host takes from `@kumikijs/runtime` for it, renderers and an episode logger among them, although the module carries a copy of the runtime of its own.
