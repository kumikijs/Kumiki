---
"@kumikijs/cli": patch
---

`kumiki test --watch` runs the tests again after every save, also one that replaces the file.

`kumiki replace` and the other edit verbs, Vim and `git checkout` all save by renaming a new file over the old one. The watch stayed on the old one, so it ran once more and then never again.
