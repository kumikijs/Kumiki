---
"@kumikijs/compiler": patch
---

An `image`'s `loading` has to be a `Text`, so `image(src=u, alt="Logo", loading=true)`, which loaded the image as if none were written, is now E0201: write `"lazy"` or `"eager"`.
