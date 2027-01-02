---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": patch
---

`kumiki check` warns of an HTTP effect with no `decode`, whose answer reaches `.ok` unchecked, and `kumiki fix <file> W0236` writes the decoder its `out=` asks for.
