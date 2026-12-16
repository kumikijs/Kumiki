---
"@kumikijs/compiler": patch
---

E0128's advice to write a value where it is used ("a `fn` call as `Card(f())` and a `let`'s value in place of its name") now follows only a `fn` call or a `let` in a container, the two values it is about; a variant constructor, a literal or a slot gets the `text(…)` advice alone.
