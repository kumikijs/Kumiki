---
"@kumikijs/cli": patch
"@kumikijs/runtime": patch
---

`kumiki replay --mock` refuses an effect that the program does not have, and names the nearest one.

A misspelt name was taken as no mock at all, and the command exited with 0. It exits with 2 now, before it replays anything. A mock of an effect that no replayed step started is told of after the final slots.
