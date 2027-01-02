---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/vite": minor
---

After the diagnostics, `kumiki check`, `kumiki build` and the error overlay of Vite name the command that explains them: `kumiki explain E0201`.

Some messages named a file of this repository (`see docs/spec/…`), which a project that installs Kumiki does not have; they no longer do. `kumiki check` also prints a program it cannot read as `error E0000 parse-error at 3:5: …`, in the form of every other diagnostic, as `kumiki build` does.
