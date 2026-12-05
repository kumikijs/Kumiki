---
"@kumikijs/runtime": patch
---

Under `policy=debounce`, when a host's episode logger throws as a newer emit replaces a pending request, an `http.cancel` that the `app.error` reducer emits for either emit's id now stops the newer request, instead of finding nothing and letting it launch

When a debounced emit replaced a pending timer, it released the replaced
request before it set its own timer, and a host's episode logger that threw as
it recorded that release, or as the release committed an episode, ran the
`app.error` reducer in between. A cancel that reducer emitted, of the replacing
emit's id or of the replaced one's, found no timer, so the replacing emit set
its timer afterwards and its request launched. The cancel now keeps that timer
from being set and is recorded as an `effect-cancel` step. An emit of the same
effect that the reducer makes before such a cancel replaces the emit, so the
cancel reaches it, and one it makes after the cancel is a request of its own.
