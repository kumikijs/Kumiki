---
"@kumikijs/compiler": patch
---

An http request's own `headers` is checked as `Map(Text, Text)`, as `app.http.headers` is: `headers: 42`, bare keys (write `{"Accept": "text/csv"}`, not `{Accept: "text/csv"}`) and a value that is not a `Text` are each E0201.
