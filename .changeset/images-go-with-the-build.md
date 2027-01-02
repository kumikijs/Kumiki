---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

`kumiki build` copies the files of `public/`, next to the program, into what it writes, and warns (W0244) of an image, a video or an icon whose URL the program writes out and the build has no file for.

`kumiki dev` serves the same files and no others: one that is next to the program but not in `public/` was shown by the dev server and then missing from the build. A file of `public/` with the name of one that the build writes stops the build.
