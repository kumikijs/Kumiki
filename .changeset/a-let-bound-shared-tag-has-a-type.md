---
"@kumikijs/compiler": patch
---

A tag that two unions declare, or that a standard-library union declares too, now has a type in a `let`, an operand and a `latest-per-key` key, so `kumiki check` checks its uses there, and a variant written there with a number of payloads that no union declaring its tag gives it, such as `Pt(1.5, 2.5)` or `Origin(1)` beside `type Pt = Pt(Float) | Origin`, is now E0213.

Where no type is declared, such a tag is a value of the union of that variant alone, carrying the payloads written. Beside `type Outcome = Ok(Int) | Fail` and `type Other = Done | Fail`, `let v = Fail` is the union `Fail`. It lands in an `Outcome` slot and an `Other` slot alike, and a `match` whose arms name `Done` reads it as `Other`. Before, it had no type, so nothing checked what it was written into or read from:

```
before: (no diagnostic)
after:  error E0201 type-mismatch at 6:14: Expected Int but got Fail
```

A member no union has is E0108, as on any union (`v.value`). A tag only a standard-library union declares is a value of that union: `Json(1.5)` is an `HttpBody(Float)`. Such values are typed in a List too, so `[Empty].map($2.show)` is now E0103, as it is over any typed List, whose `.map` binds only `$1`.

A member that puts a sibling tag beside such a value reads it as the first union that declares both tags and holds it: with `type Cell = Empty | Full(Int)`, `[Empty].push(Full(1))` is a `List(Cell)`, and so it is for `contains`, `insert`, `concat` and a `get-or`'s default. Where no union declares both, the element is undecided.

A match that reads such a value as a generic union applies the union to the payloads written, so with `type Tagged(A) = Tag(A) | Untagged` beside `type Label = Tag(Text) | Plain`, `match Tag(1.5) with | Tag(x) -> x | Untagged -> 0` binds `x` as a `Float`. The same now holds for a `Some`, `None`, `Ok` or `Err` that a match reads as a program's own generic union.

A variant written with a number of payloads that no union declaring its tag gives it, such as `let v = Fail(1)`, `Pt(1.5, 2.5)` or `Origin(1)`, had no type either and was never reported. It is now E0213 there, as it is where a type is declared: `Variant "Fail" carries 0 payload(s) but got 1`. Where the unions give the tag different counts, the message lists each (`carries 0 or 1 payload(s)`). A primitive's name written alone, such as `Text`, is not reported, since it is as much the primitive's name as `HttpBody`'s tag, and neither is a variant passed to a function that is not defined, which may have meant a type there, as `Decoder.Json(Pt)` does.

A `latest-per-key` key such a variant builds is now typed, so one holding a `Float` is E0233, as a key built from a tag one union declares already was.
