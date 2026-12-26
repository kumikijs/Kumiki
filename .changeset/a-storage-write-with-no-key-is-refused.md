---
"@kumikijs/compiler": minor
---

`kumiki check` refuses (E0308) a `storage.write` or `session.write` effect whose request has no `Text` under `key`, which its handler could only fail on.

A storage write takes `{key: Text, value: T}` to write, `{key: Text}` to remove, and an effect declared `in=Unit` with no `map-request` to clear. Any other request was accepted and answered `.err` on every emit:

```
effect persist cap=storage.write in=Map(ItemId, Item) out=Result(Unit, Text)

before: ok
after:  error E0308 not-a-storage-write at 1:34: effect "persist" with cap=storage.write is no write, remove or clear: its input is Map(ItemId, Item), which has no field "key" — a write is {key: Text, value: T}, a remove is {key: Text}, and a clear is in=Unit with no map-request
```

The usual fix is to name the key in a `map-request`: `map-request={key: "items", value: $1}`.
