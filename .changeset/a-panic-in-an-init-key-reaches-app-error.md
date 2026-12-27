---
"@kumikijs/runtime": patch
---

A panic in the `latest-per-key` key of an `app.init` entry is told to `app.error`, and the app still mounts, instead of throwing out of `mount()`.

No reducer body emits an `app.init` entry, so the mount reads its key as it dispatches the entry. A key that panicked there, such as `account.get` while `account` is `None`, threw out of `mount()`: nothing was mounted and no `app.error` reducer ran. It is now reported as a throw past a request's launch is, to `console.error` and to `app.error` under `category: "effect"` with `location` `effect "<name>"`, and with an `episode-id` that is `None` unless the host's episode logger has an episode open as the mount runs. That entry's request does not run, the entries after it are still dispatched, and `app.start` and the first render follow as on any mount (docs/spec/http.md, docs/spec/lifecycle.md).
