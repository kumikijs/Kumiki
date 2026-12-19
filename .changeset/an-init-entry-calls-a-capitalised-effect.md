---
"@kumikijs/compiler": patch
---

An `app.init` entry calls a capitalised effect as it calls a lowercase one, so `init = [Audit(0)]` runs `Audit` at start-up.

`emit Audit(0)` in a reducer already called an effect named `Audit`, but in `app.init` the same entry parsed as a variant and was refused:

```
before: error E0104 init-not-effect-call at 13:15: app.init entries must be effect calls
after:  (no diagnostic)
```

An init entry is an effect call, so a capitalised name written with parentheses is now read as the effect of that name, and every check of a lowercase entry applies to it: capability (E0301), argument count (E0213) and type (E0202), and a route read in an argument (E0120). `kumiki refs`, `kumiki rename` and `kumiki fix` see it too. `Audit()` calls an effect whose `in=` is `Unit`.

A capitalised name written with parentheses that names no effect, `Some(1)` included, is now `undef-effect`, `Reference to undefined effect "Some"`, as `nope(1)` is, so `kumiki fix` can offer a close effect name. A name written bare (`Audit`, `None`) stays `init-not-effect-call`, as a bare lowercase name does.
