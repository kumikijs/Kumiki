---
"@kumikijs/runtime": patch
---

An app whose initial route throws while it is resolved, such as a redirect to another origin that `history.replaceState` refuses, now opens on its `/404` page and reports the throw to `console.error` and `app.error` under `category: "route"`, where `mount` threw and left the page empty.

The throw came out of `mount`, which disposed the app on its way out, so the target was left
empty: no `/404` page, no `app.error`, and nothing the user could click. `kumiki smoke` reported
`mounted=false, rendered=false`. The mount now carries on from the `/404` page at the path the
router read: `app.init`, `app.start` and the page's `route.enter` run, and the router follows the
moves after it. The throw is reported once the app is on that page, so an `app.error` reducer can
navigate it on. `PanicCategory` gains `"route"`, and `docs/spec/routing.md` describes the fallback
where it reserves `/404`.
