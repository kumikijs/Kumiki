---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/runtime": patch
---

A style prop or an `@` reference naming a token that does not exist, such as `bg: "primry"`, is now warned about (W0224).

A shorthand prop passes what is no token's name on as CSS, so the browser dropped the misspelt one without a word. A value CSS reads there (`"teal"`, `"#fff"`, `"inherit"`) is not reported. The tokens are those of the theme the app renders with, and the built-in ones.
