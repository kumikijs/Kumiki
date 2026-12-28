---
"@kumikijs/runtime": patch
---

A `link` to a `javascript:` target, or to any other scheme no link is followed to, is rendered without an `href`, in the page and in the HTML `renderToString` writes.

Only a plain click was refused before: a click with a modifier key, "open in new tab" and a served page whose script had not run followed the `href`.
