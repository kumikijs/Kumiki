---
"@kumikijs/compiler": patch
---

The second bind of an effect's result, `$input` in `eff.ok($value, $input)`, has the type the effect's `in=` declares: a field of it is read as the field, a misspelt one is E0108, and using it as another type is E0201, as is a test's `given.event.key` of another type and an `app.http` status handler whose second bind another effect's input would reach.
