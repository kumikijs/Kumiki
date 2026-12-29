---
"@kumikijs/runtime": patch
---

A theme switch no longer keeps what the theme before set and the new one leaves out, such as a dark theme's white text on a light page.

What a theme leaves out is the host page's own style again. A name no theme has gives the page of an app without a theme, as the warning in the console says. So does `dispose`, unless another app with a theme is on the page, which has its own shown again. An app without a theme leaves the page alone.
