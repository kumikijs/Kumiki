---
"@kumikijs/runtime": patch
"@kumikijs/compiler": patch
---

`Time.format`, and a date field bound to a `Time`, report a value that names no instant on `console.error`, so `kumiki smoke` and a scenario step's `noErrors` flag a page that shows `0NaN-NaN-NaN NaN:NaN` or an empty date field

`format` renders every field of a value that names no instant as `NaN`: text
`Time.parse` refuses, such as `"next tuesday"` or `"1772877600000"`, a field
that is missing, or a number past the range the platform's clock holds. It
used to do so silently, so a page showing `0NaN-NaN-NaN NaN:NaN` passed every
verification tier. Each such call now logs

```
[kumiki] Time.format("yyyy-MM-dd HH:mm") was given "next tuesday", which names no instant, so each field renders as NaN
```

and renders the same text as before. An `input` of `type="date"` or
`type="datetime-local"` bound to a `Time` shows its value through the same
formatting, and is left empty by such a value; it reports it too, naming the
field as the program writes it:

```
[kumiki] input(bind=day, type="date") was given "next tuesday", which names no instant, so the field shows nothing
```

A `Date` or a `bigint` in such a report, or in a refused slot write's, is shown
with its kind, as `a Date (2026-08-14T12:00:00.000Z)` or `a bigint (1)`. The
spec's stdlib.md says so under `Time`, and forms.md under `bind`.
