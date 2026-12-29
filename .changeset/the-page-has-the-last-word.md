---
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
---

A `class` restyles a `button`, `input`, `heading`, `link`, `card` or `popover` under a theme: every rule of the page's own CSS now wins over the theme and the built-in look, wherever its sheet stands.

The runtime's rules are in the cascade layer `kumiki`, which comes before any other, so Tailwind's utilities win over them too, and so does a CSS reset. The padding, the margin and the radius of a `card` are such rules and no longer inline. The `html` of `renderToString` starts with a `<style>` that holds them. Under a Content-Security-Policy that keeps inline styles out, pass its nonce as `nonce` to `mount`, `defineKumikiElement` and `renderToString`. An app mounted in a shadow root has the rules in that root.
