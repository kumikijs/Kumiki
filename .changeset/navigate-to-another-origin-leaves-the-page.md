---
"@kumikijs/runtime": patch
---

A `navigate` or `navigate-replace` to another origin now navigates the document there, as a link to it does, instead of failing with a `SecurityError`.

`emit navigate({path: "https://example.com/away"})` passed `check`, and at run time the history router handed the URL to `history.pushState`, which refuses any URL on another origin:

```
before: [kumiki] effect "navigate" returned an error with no .err reducer: SecurityError: Failed to execute 'pushState' on 'History': A history state object with URL 'https://example.com/away' cannot be created in a document with origin 'http://localhost' …
after:  (the document navigates to https://example.com/away)
```

A target on another origin (`https://…`, `//host`, `mailto:`, `tel:`) does not move the router. `navigate` calls `location.assign` and `navigate-replace` calls `location.replace`, under both the history and the memory router. No `route.leave` reducer runs, as none runs for a link the browser follows. Off-origin is judged against the page's own URL, with the same rule a link click uses. An absolute URL to the page's own origin is still the router's.

A target with a scheme no link is followed to either, such as `javascript:` or `data:`, is refused. Nothing navigates, and the effect's `err` names the target: `"javascript:alert(1)" uses a scheme this runtime does not navigate to`.
