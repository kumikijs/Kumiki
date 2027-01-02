---
"@kumikijs/compiler": minor
"@kumikijs/cli": patch
---

A block in braces is accepted wherever a statement is, `do= { … }` included.

The grammar had `block` among the statements and the parser refused it there with `Expected ident, got op({)`. A `let` in the block is its own. `kumiki refs` and `kumiki rename` also follow a `let` written in a branch, an arm, a loop or a block to the end of that body: a read there of a name a slot has too was listed as the slot's, and renamed with it.
