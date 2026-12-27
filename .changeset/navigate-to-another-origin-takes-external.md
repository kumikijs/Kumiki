---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": patch
---

`navigate` and `navigate-replace` take `external: true` to send the document to a target on another origin, and without it refuse such a target as the effect's `err`, where the history router used to throw a `SecurityError` and the memory router showed `/404`.

`emit navigate({path: "https://example.com/away"})` passed `check`, and at run time the history router handed the URL to `history.pushState`, which refuses any URL on another origin:

```
before: [kumiki] effect "navigate" returned an error with no .err reducer: SecurityError: Failed to execute 'pushState' on 'History': A history state object with URL 'https://example.com/away' cannot be created in a document with origin 'http://localhost' …
after:  Error: "https://example.com" is outside this app; add external: true to follow it
```

Leaving the app is opt-in because a reducer can compute its target from what a visitor sent, such as a `?next=` after sign-in. With `external: true`, a target on another origin (`https://…`, `//host`, `/\host`, `mailto:`, and `http:b` on an `https:` page) does not move the router, under either router: `navigate` calls `location.assign` and `navigate-replace` calls `location.replace`. One that loads another document unloads the app, so no `route.leave` reducer runs, as none runs for a link the browser follows; a `mailto:`, `tel:` or `sms:` target loads no document and leaves the app where it is. Off-origin is judged as the browser reads an `href` in the page, against the document's base URL, with the same rule a link click uses.

A target no link is followed to is refused with or without `external`, and its `err` names the scheme rather than the whole target: `Error: "javascript:" is a scheme this runtime does not navigate to`. So is one that names an origin but is no URL (`https://exa mple.com/x`), which a link click now cancels too. A template written as a path stays one when an empty param leaves `//` in front: `{path: "/{team}/{user}", params: {team: "", user: "evil.com"}}` goes to the path `//evil.com`.

`kumiki smoke` and `kumiki run`, and the MCP server's smoke and scenario tools, start each run on the page root, where a run before could leave the page on another path or another origin.
