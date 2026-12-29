---
"@kumikijs/cli": patch
---

`--body-file -` and `--patch-file -` wait for a writer that has not written yet, and read all it writes.

They used to fail with `EAGAIN` unless the data was in the pipe before the CLI looked, so `echo … | kumiki replace` worked and a script, `jq` or another `kumiki` before the pipe did not.
