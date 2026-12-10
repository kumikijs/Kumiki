---
"@kumikijs/runtime": patch
---

An app whose initial route throws while it is resolved, such as a redirect the browser refuses to write into the URL in a sandboxed frame, now opens on its `/404` page and reports the throw to `console.error` and `app.error` under `category: "route"`, where `mount` threw and left the page empty.

The throw came out of `mount`, which disposed the app on its way out, so the target was left
empty: no `/404` page, no `app.error`, and nothing the user could click. The mount now carries on
from the `/404` page at the location the router read, its query and hash included: `app.init`,
`app.start` and the page's `route.enter` run, and the router follows the moves after it, leaving
the page for whatever route its path resolves to. The throw is reported once the app has rendered
that page, so an `app.error` reducer can navigate it on where the router can still write.
`PanicCategory` gains `"route"`, the routing module gains `notFound`, and `docs/spec/routing.md`
describes the fallback where it reserves `/404`.
