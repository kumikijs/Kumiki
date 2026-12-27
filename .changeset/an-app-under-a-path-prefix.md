---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
"@kumikijs/vite": minor
---

An app can be served under a path prefix: `kumiki build --base /my-app/` and `kumiki dev --base /my-app/` take it, the Vite plugin reads Vite's own `base`, and the program's routes, links and `navigate`s stay paths below it.

`mount`, `hydrate`, `defineKumikiElement`, `renderToString` and `compile` take the same `base`. In a Vite project with a `base`, routes that spell it out no longer match: take it out of `app.routes` and of the links. Where `base` is a path that only says where the assets are served, write `kumiki({ base: "/" })`. `kumiki dev` also answers a reload of any route now, where it answered 404 for every path but `/`.
