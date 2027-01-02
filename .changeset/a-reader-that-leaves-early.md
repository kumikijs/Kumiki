---
"@kumikijs/cli": patch
"kumiki": patch
---

`kumiki spec language/types | head -1` prints the line and succeeds, where a reader that closed the pipe early ended the command with an `EPIPE` stack trace.

The command goes on to its own end and keeps its exit code. Another write error, such as a full disk, is reported in one line with exit code 1.
