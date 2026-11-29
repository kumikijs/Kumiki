---
"@kumikijs/compiler": minor
---

`Decoder.Json(T)` hands on only what `T` declares: it removes from each record every key its type does not declare, and from each variant every key but its tag and payloads, so `show` and `==` see a value of `T` and a record it reads never reads as a variant.

A server answering `{"_tag": "a", "n": 1, "note": "x"}` for `Decoder.Json({n: Int})` used to reach `.ok` with both keys kept. The runtime tells a variant from a record by its `_tag` field, so `$v.show` rendered the record as the variant `a`, and `$v == {n=1}` was `false`:

```
before: $v.show  →  "a"         $v == {n=1}  →  false
after:  $v.show  →  "{n: 1}"    $v == {n=1}  →  true
```

A variant keeps its `_tag` and its payloads `_0`, `_1`, …, so `{"_tag": "None", "_0": 1}` read as an `Option(Int)` is `None`. A `File` keeps `_file`, the runtime's handle on the picked file, and a `Route` keeps `childPattern`, the sub-route's pattern under a nested route. A `Map` keeps every key and a `Set` every member. A structured `Map` key or `Set` member is not pruned, since one with fewer keys is another key, so one that holds a key its type does not declare is refused. Positions past the 32 levels the check walks into a growing generic are left as they came.

The same check runs on `storage.read`, `session.read` and `indexed.read` by key (`indexed-query` has no `decode`), so a value an older build stored is read without the fields its type no longer declares. Storage keeps them until the app writes the value back, and a write-back stores it without them: they are gone for good, and on IndexedDB a record that loses a field an index reads drops out of that index. A `Set` member or a `Map` key an older build stored with such a field is refused instead, so the whole read is `.err`. An IndexedDB store whose key field `T` does not declare now reads by key without that field, which `indexed-write` adds to the record, so `indexed-read` and `indexed-query` no longer give back `==` records.

A host provider's `decode` removes the keys from the value it was given, so the provider must deliver that same value, and that value must not hold one object at two positions, since the check prunes it for each position's type in turn. The built-in `indexed.read` checks a copy of the stored record in which no two positions share anything the check prunes, so a record stored holding one object at two positions reads the same as one that holds two. A key `decode` cannot remove, from a frozen or sealed value, is refused at that key as `undeclared`.
