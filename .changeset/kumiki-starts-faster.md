---
"@kumikijs/cli": patch
"kumiki": patch
---

`kumiki` loads only the verb a run names, and Node keeps the code it compiled for the next run.

Every verb loaded every other verb's modules before it ran, so `kumiki check` loaded the runtime that `smoke` drives and the AI-edit verbs it never calls. The program now registers only the verb a run names; `kumiki`, `kumiki --help` and an unknown verb still load them all, so help lists every verb as before. The entry also turns on Node's module compile cache (`module.enableCompileCache()`, in `os.tmpdir()/node-compile-cache` unless `NODE_COMPILE_CACHE` names another directory; `NODE_DISABLE_COMPILE_CACHE=1` turns it off), so a later run reads the compiled code back instead of compiling it again. From the published package a run was already quick, and the two save little there; run from source, where Node strips the types of every module it loads, `kumiki check` starts in about half the time.
