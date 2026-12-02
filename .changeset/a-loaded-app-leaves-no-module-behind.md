---
"@kumikijs/cli": patch
"@kumikijs/compiler": patch
---

`kumiki smoke`, `test`, `run` and `replay` no longer leave the compiled app, with a copy of the runtime in it, in the OS temp directory each time they run.

Each run wrote the compiled app, with the whole runtime bundle inlined, to a fresh `kumiki-smoke-*` directory under `os.tmpdir()` — about 300 kB a run — and never removed it. The module now imports the runtime bundle from `@kumikijs/runtime` instead of carrying a copy, and its directory is removed once it has loaded. A module that throws as it loads stays, and the error names its file; a removal another process holds up leaves the directory behind rather than failing the run. Each load in a process imports the runtime under a query of its own, so it still gets a runtime instance of its own, and the queries are the same from one run to the next, so Node's compile cache, which `kumiki` now turns on, reads the runtime back instead of adding it again: what a load adds there is its app module's entry, about 2 kB. Writing a few kB instead of 300 kB also makes the load itself faster, most of all where a virus scanner reads every new script file. `@kumikijs/compiler/node` exports `nodeRuntimeBundlePath()`, the file `nodeRuntimeBundleReader()` reads.
