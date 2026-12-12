---
"@kumikijs/runtime": patch
---

Under the memory router, a link or a `navigate` / `navigate-replace` to an absolute URL on the page's own origin now lands on the path it names, as it does under the history router, instead of on `/404`.

The memory router held the whole URL as its path, so `link(to="http://localhost:3000/guide")` on a page served from `http://localhost:3000` matched no route:

```
before: Not found http://localhost:3000/guide
after:  Guide
```

The target's path, query and hash are kept, as `location` reads them after the history router's write. In a sandboxed frame, whose origin is opaque, an absolute URL is still on another origin: a link to it leaves the app, as does a `navigate` with `external: true`.
