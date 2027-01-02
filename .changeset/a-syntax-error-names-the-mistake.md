---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

A syntax error names the mistake and shows what to write in its place: `List<Task>` is answered by `List(Task)`, `a and b` by `&&`, `//` by `#`, and `min-length(8)` by `len-gt(7)`.

`init=[load]` and an element's `id` alone in an event are answered by `load()` and `Home#agree-box`, which `kumiki fix` writes. A `;` may follow the last statement. The message of an `E0000` no longer repeats the position that stands before it.
