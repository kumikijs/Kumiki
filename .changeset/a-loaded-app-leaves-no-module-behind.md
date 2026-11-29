---
"@kumikijs/cli": patch
"@kumikijs/compiler": patch
---

`kumiki smoke`, `test`, `run` and `replay` no longer leave a copy of the app and the runtime in the OS temp directory each time they run.

Each run wrote the compiled app, with the whole runtime bundle inlined, to a fresh `kumiki-smoke-*` directory under `os.tmpdir()` — about 300 kB a run — and never removed it. The module now imports the runtime bundle from `@kumikijs/runtime` instead of carrying a copy, under a query of its own so each load still gets a runtime instance of its own, and its directory is removed once it has loaded; one whose load throws stays, so the file its stack names can be opened. Writing a few kB instead of 300 kB also makes the load itself faster, most of all where a virus scanner reads every new script file. `@kumikijs/compiler/node` exports `nodeRuntimeBundlePath()`, the file `nodeRuntimeBundleReader()` reads.
