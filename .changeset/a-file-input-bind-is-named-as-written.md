---
"@kumikijs/compiler": patch
---

E0205 names a file input's `bind=` target as it is written: a slot or a path without quotes, and a text literal in its quotes.

It printed a slot's name in quotes, as if it were text, and `"<expr>"` for anything else, a text literal and a path into a slot among them:

```
before: input(type="file") does not support bind="<expr>"; …   (for bind="title" and bind=form.name)
        input(type="file") does not support bind="title"; …    (for bind=title)
after:  input(type="file") does not support bind="title"; …
        input(type="file") does not support bind=form.name; …
        input(type="file") does not support bind=title; …
```

A call's arguments print as `…`, as E0602 prints them, and a target that is no name, literal or path, such as `1 + 2`, prints as `bind=…`.
