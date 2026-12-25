---
"@kumikijs/cli": patch
"@kumikijs/mcp": patch
"@kumikijs/compiler": patch
---

`kumiki add`, `replace`, `edit`, `patch apply` and `patch revert` refuse a write that would change what a name in another definition reads, such as adding a `fn random` or a `type Email` to a file that uses the built-in `random()` or the standard `Email`.
