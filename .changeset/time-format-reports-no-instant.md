---
"@kumikijs/runtime": patch
---

`Time.format` reports a value that names no instant on `console.error`, so `kumiki smoke` and a scenario step's `noErrors` flag a page that shows `0NaN-NaN-NaN NaN:NaN`

`format` renders every field of a value that names no instant as `NaN`: text
`Time.parse` refuses, such as `"next tuesday"` or `"1772877600000"`, a field
that is missing, or a number past the range the platform's clock holds. It
used to do so silently, so a page showing `0NaN-NaN-NaN NaN:NaN` passed every
verification tier. Each such call now logs

```
[kumiki] Time.format("yyyy-MM-dd HH:mm") was given "next tuesday", which names no instant, so each field renders as NaN
```

and renders the same text as before. The spec's stdlib.md says so under `Time`.
