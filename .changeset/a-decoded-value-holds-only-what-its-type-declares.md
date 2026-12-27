---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

`Decoder.Json(T)` reads a value into a new one holding only what `T` declares, each record its fields and each variant its tag and payloads, so `show` and `==` see a value of `T` and a record it reads never reads as a variant.

A server answering `{"_tag": "a", "n": 1, "note": "x"}` for `Decoder.Json({n: Int})` used to reach `.ok` with both keys kept. The runtime tells a variant from a record by its `_tag` field, so `$v.show` rendered the record as the variant `a`, and `$v == {n=1}` was `false`:

```
before: $v.show  →  "a"         $v == {n=1}  →  false
after:  $v.show  →  "{n: 1}"    $v == {n=1}  →  true
```

A variant keeps its `_tag` and its payloads `_0`, `_1`, …, so `{"_tag": "None", "_0": 1}` read as an `Option(Int)` is `None`. A `File` keeps `_file`, the runtime's handle on the picked file, and a `Route` keeps `childPattern`, the sub-route's pattern under a nested route. A `Map` keeps every key and a `Set` every member. A structured `Map` key or `Set` member is not read without such a key, since one with fewer keys is another key, so one that holds a key its type does not declare is refused. One object at two positions, as a structured clone or a host's cache can hold, is read at each position as that position's type. A `Bytes`, and a position past the 32 levels the check walks into a growing generic, are handed on as they came. A `T` that is a `Time` itself reads ISO 8601 text as a `Time` field does.

The same check runs on `storage.read`, `session.read` and `indexed.read` by key (`indexed-query` has no `decode`), so a value an older build stored is read without the fields its type no longer declares. Storage keeps them until the app writes the value back, and a write-back stores it without them: they are gone for good, and on IndexedDB a record that loses a field an index reads drops out of that index. A `Set` member or a `Map` key an older build stored with such a field is refused instead, so the whole read is `.err`. An IndexedDB store whose key field `T` does not declare now reads by key without that field, which `indexed-write` adds to the record, so `indexed-read` and `indexed-query` no longer give back `==` records.

A host provider for a read capability must now deliver the `value` its request's `decode` answers. `decode` used to answer `undefined` for a value it took, and the provider delivered the value it had checked. It now answers as a provider does, `{kind: "ok", value}` with the value it read or `{kind: "err", value}` with the first failure, and leaves the value it was given as it was, a frozen one included, so a provider that delivers what it parsed hands on every key `T` does not declare and each `Time` as text. The `Decoder` type a generated `.gen.ts` declares says the same, which is a breaking change to its TypeScript signature, hence the minor bump.
