---
"@kumikijs/compiler": patch
---

`check` judges a literal key into a record or a `File` as the field it names: `cfg["nope"]` is E0108 as `cfg.nope` is, `file["name"]` is a `Text`, and a record's key that is no `Text`, such as `cfg[0]`, is E0238.
