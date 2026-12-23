---
"@kumikijs/compiler": patch
---

`check` refuses a `fmt` template that is not a `Text` and a `file-url` argument that is not a `File`, where a number as the template rendered in place of the text and a URL held in a `Text` gave an empty URL.

`fmt(n, "{0} items")` with `n : Int` used the number as the template and dropped the text, and `file-url(logo)` on a URL held in a `Text` was `""`. Both are now E0201 at the argument:

```
before: (no diagnostic)
after:  error E0201 type-mismatch at 5:22: Expected Text but got Int
after:  error E0201 type-mismatch at 6:28: Expected File but got Text
```

The arguments after a template are not checked against a type, since `fmt` renders them; an opaque handle there is still E0204.

An `Option(File)` is not a `File`: `file-url(avatar)` for `slot avatar : Option(File)` checked and showed the picked file before, and is E0201 now. Write `file-url(avatar.get)` where the slot is known to hold a file, or `match` on it.
