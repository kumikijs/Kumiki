---
"@kumikijs/compiler": patch
---

The second bind of an effect's result, `$input` in `eff.ok($value, $input)`, has the type the effect's `in=` declares: a field of it is read as the field, a misspelt one is E0108, and passing the whole input where its id belongs is E0201.
