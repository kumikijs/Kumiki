---
"@kumikijs/compiler": minor
---

`kumiki check` refuses an effect whose built-in request leaves out a field its capability needs (E0309), or gives `url`, `query`, `key`, `store` or `index` a value of another type (E0201).

Such a request passed `check` and then did something else: a `storage.read` with no `key` answered `None` as if nothing had been saved, and an `http.*` request with no `url` fetched the page itself. An app whose `app.http` gives a `base-url` may still leave `url` out, which requests the base.

```
effect load cap=storage.read in=Text out=Result(Option(Int), Text)

before: ok
after:  error E0309 incomplete-request at 1:34: effect "load" with cap=storage.read makes an incomplete request: its input is Text, which has no field "key" — the storage.read request needs {key: Text}
```

The usual fix is a `map-request` that names the field: `map-request={key: $1, decode: Decoder.Json(Int)}`. A query's values are `Text`, so a number there is written as its text: `query: {"page": page.show}`.
