---
"@kumikijs/runtime": patch
---

A child laid over an `overlay` takes the pointer only where it is drawn, so a badge or a notice in a corner no longer keeps clicks from the whole base layer.

The layer around each overlaid child covers the base to place the child in it. It now lets the pointer through, in the mounted page and in the server's HTML, and the child in it takes its own.
