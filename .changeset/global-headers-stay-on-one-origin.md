---
"@kumikijs/runtime": minor
---

`app.http.headers` go only with a request to the app's own API: the origin of `base-url`, or the page's own where the app writes none.

Without a `base-url` they went with every request, so a token in them reached any host a url named, or a `<base href>` in the page. An app whose API is on another origin than its page now writes that origin as its `base-url`; the first request the headers are withheld from logs a warning that says so.
