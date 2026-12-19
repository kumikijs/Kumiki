---
"@kumikijs/cli": patch
---

`kumiki check`, `build`, `smoke`, `run` and `test` now write their whole report before they exit with 1, so a reader slower than the CLI no longer loses the end of a long one.

On Linux, Node writes to a pipe asynchronously. These verbs printed their report and called `process.exit(1)` at once, which dropped whatever the pipe had not taken yet: an agent, a pager or a busy CI log reading `kumiki check` on a program with 3,000 errors got the first few hundred lines, with nothing saying the rest was missing. They now set the exit code and return, and Node exits once the report is written.

The error a verb stops on, such as the compile failure `smoke`, `run` and `test` report for a program that does not compile, is written in full the same way. That path still ends the process itself once the error is written, because a verb can fail with something still running, like `dev` on a port another process holds.
