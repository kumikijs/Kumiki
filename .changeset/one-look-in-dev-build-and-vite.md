---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/vite": patch
"@kumikijs/mcp": patch
---

An app looks the same in `kumiki dev`, in a build and through the Vite plugin: the base styles come with the runtime, and the 24px around a page is the `page` tile's own padding, which `pad` changes.

They were in the HTML that `kumiki build` writes and nowhere else. A page that reaches the edges of the window is `page(…) {pad: 0}`. A route whose tile is not a `page` has no padding of its own in a build any more, and a build no longer paints an off-white background and dark gray text that no theme asked for. An input, a textarea and a select take the font of the page as a button does. An app that is only a part of a page leaves the rest of it as it is.
