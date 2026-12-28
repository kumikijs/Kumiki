---
"@kumikijs/runtime": patch
"@kumikijs/compiler": patch
---

What a visitor types, checks or chooses in a served page before its script arrives is kept as the page hydrates.

The render that ends hydration replaces the served markup, and took the entry with it: on a slow connection a sign-in form lost what had been typed. The control that takes its place is now given the entry, with the `input` and `change` events of one made then, so a bound slot takes it under its type and the reducers on the control run. The caret stays where it was. A cold boot over served markup (`mount` given `served: true`) does the same.
