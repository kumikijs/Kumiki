---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A `->>` redirect whose target names another origin, such as `"/" ->> "https://example.com/away"`, is reported by `check` instead of making the app throw as it mounts.

A redirect replaces the URL inside the app's own history, and a browser refuses a URL on another origin there, so such a redirect at the path the app mounted at threw out of `mount` and rendered nothing:

```
before: (no diagnostic)
after:  error E0125 redirect-off-origin at 6:15: Redirect "/" ->> "https://example.com/away" leaves the app: a redirect lands on a path this app serves, and "https://example.com/away" names an origin of its own — to send a visitor there, render a link(to="https://example.com/away")
```

It is E0125 with a new kind, `redirect-off-origin`, reported at the entry for any target that names a scheme (`https:`, `mailto:`, `tel:`) or a host (`//cdn.example.com/a`). It is the entry's one report: a name in it that the source does not bind is not reported as well, and `"/a" ->> "https://example.com/a"` is no longer reported as an E0010 cycle.

A route table handed to the runtime without the compiler can still hold such a target. The runtime now stops the chain there as it stops a loop. It reports `[kumiki] redirect to another origin: … — stopped, no redirect applied` and applies no redirect, under either router, in a `sub-routes` map and in `renderToString`.
