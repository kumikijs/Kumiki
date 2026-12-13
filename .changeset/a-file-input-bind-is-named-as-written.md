---
"@kumikijs/compiler": patch
---

E0205 names a file input's `bind=` target as it is written, and E0205, E0229 and E0230 quote a text literal so that, pasted into a program, it reads back to the same text.

It printed a slot's name in quotes, as if it were text, and `"<expr>"` for anything else, a text literal and a path into a slot among them:

```
before: input(type="file") does not support bind="<expr>"; …   (for bind="title" and bind=form.name)
        input(type="file") does not support bind="title"; …    (for bind=title)
after:  input(type="file") does not support bind="title"; …
        input(type="file") does not support bind=form.name; …
        input(type="file") does not support bind=title; …
```

A literal or a variant prints as it is spelled, with any `-` or `!` before it (`bind=()`, `bind=None`, `bind=forms[-1].name`). A call's arguments and a variant's payload print as `…`, as E0602 prints a call's, and a target that is no name, literal, variant or path, such as `1 + 2`, prints as `bind=…`.

A text literal's control characters are written as Kumiki escapes (`"a\u{1}b"`, `"\u{8}"`) where they were JSON's (`"a\u0001b"`, `"\b"`), which the lexer refuses.
