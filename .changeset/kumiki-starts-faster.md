---
"@kumikijs/cli": patch
"kumiki": patch
---

`kumiki` turns on Node's compile cache, so a run reads back the code an earlier run compiled instead of compiling it again.

The entry calls `module.enableCompileCache()` before it loads the program. The cache is in `os.tmpdir()/node-compile-cache` unless `NODE_COMPILE_CACHE` names another directory, and `NODE_DISABLE_COMPILE_CACHE=1` turns it off. The program also registers only the verb a run names; `kumiki`, `kumiki --help` and an unknown verb still register them all, so help lists every verb as before. Run from source, where Node strips the types of every module it loads, that spares the modules of the verbs a run does not name, and `kumiki check` starts in about half the time. The published package puts the CLI's modules in one chunk, so there a run still loads every verb. A verb whose module fails to load is reported with its stack, which names the file.
