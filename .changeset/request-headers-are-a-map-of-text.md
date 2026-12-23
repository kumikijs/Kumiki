---
"@kumikijs/compiler": patch
---

An http request's own `headers` is checked as `Map(Text, Text)`, as `app.http.headers` is: `headers: 42` in a `map-request` is E0201 instead of a request sent with no headers.
