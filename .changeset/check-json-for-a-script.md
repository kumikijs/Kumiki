---
"@kumikijs/cli": minor
"kumiki": minor
---

`kumiki check --json` prints the diagnostics as one JSON array, each with its file and the definition it is in.

`[]` means the program has nothing to report; when there is no program to check, stdout stays empty and the exit code is `1`. Every verb's `--help` now shows which arguments it needs, and its usage line every option it takes. The AI-editing chapter of the spec lists the CLI as it is, with command lines that run as printed.
