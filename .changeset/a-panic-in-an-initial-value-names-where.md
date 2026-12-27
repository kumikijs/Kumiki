---
"@kumikijs/cli": patch
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A panic in a slot's initial value or an `app.init` argument is reported where it happened when the app mounts, instead of throwing a bare `KumikiPanic` while the module loads.

Both are computed as the app object is built, and a panic there threw out of the module's import, with no location: nothing mounted, no `app.error` reducer ran, and `kumiki smoke` printed only `threw as it loaded: …`. The compiled module now keeps the panic, and the mount reports it. A slot whose initial value panicked has no value to start from, so the app does not start: the mount reports `[kumiki] panic in slot "<name>": …` with its stack, records it under `category: "slot"` on an episode the host's episode logger has open, and shows the built-in panic display, and `kumiki dev` shows it on its overlay after a hot update. `renderToString`, a `test` and a replay throw that panic, located at the slot. A mount that hydrates a server-rendered page starts a slot the page's snapshot holds from the snapshot, so a panic in its initial value stops nothing there. An `app.init` entry whose arguments panicked is reported as a panic in the entry's `latest-per-key` key is, to `console.error` and to `app.error` under `category: "effect"` with `location` `effect "<name>"`; its request does not run, and the app mounts. `kumiki smoke` reports either as a failure of the mount (docs/spec/language.md, docs/spec/lifecycle.md, docs/spec/runtime.md).
