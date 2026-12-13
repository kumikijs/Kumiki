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

A target that names the page's scheme but no host, such as `http:b` on an `http:` page, now goes where a relative `b` does under either router: on `/docs/intro`, to `/docs/b`.

Answering no to a leave guard on a path that begins `//`, such as `//localhost:3000/b`, now puts that path back under the history router, instead of moving to `/b` or, for `//b`, throwing `SecurityError`.
