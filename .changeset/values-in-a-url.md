---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

An HTTP request and a `link` take `params`, which fill each `{name}` of the URL percent-encoded, a `link` also takes a `query`, and `Text` has `url-encode` for a URL written anywhere else.

A request whose URL still climbs out of its path with a `..` is not sent, and is the effect's `err`. W0223 also warns of a `{name}` a `link` or a request leaves unfilled. A host provider for `http.*` builds the same URL with `requestUrl` from `@kumikijs/runtime`.
