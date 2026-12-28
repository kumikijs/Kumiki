---
"@kumikijs/runtime": minor
---

Two apps on one page keep their themes, motions and state styles apart, and an app takes its rules away when it is disposed.

Mounting an app used to replace the motions of the one before it, and each theme switch replaced the
rules of the page's only theme sheet. The rules of a theme, a motion and a state now reach the tiles
of their own app alone. The first app mounted in the document styles the page itself, as before; the
theme of any other app paints the element that app is mounted in, where it used to paint the page.
`dispose` gives the page back the background and the font it had.
