---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
---

`kumiki remove effect.navigate` deletes a declaration that restates a standard effect and leaves its uses to the built-in, where it was refused and `--cascade` deleted every reducer that emits it.
