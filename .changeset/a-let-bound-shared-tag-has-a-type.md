---
"@kumikijs/compiler": patch
---

A `let` bound to a tag that two unions declare, or that a standard-library union declares too, now has a type, so `kumiki check` checks its uses.

Where no type is declared, such a tag is a value of the union of that variant alone, carrying the payloads written. Beside `type Outcome = Ok(Int) | Fail` and `type Other = Done | Fail`, `let v = Fail` is the union `Fail`. It lands in an `Outcome` slot and an `Other` slot alike, and a `match` whose arms name `Done` reads it as `Other`. Before, it had no type, so nothing checked what it was written into or read from:

```
before: (no diagnostic)
after:  error E0201 type-mismatch at 6:14: Expected Int but got Fail
```

A member no union has is E0108, as on any union (`v.value`). A tag only a standard-library union declares is a value of that union: `Json(1.5)` is an `HttpBody(Float)`.

A variant written with as many payloads as no union declaring its tag gives it, such as `let v = Fail(1)`, had no type either and was never reported. It is now E0213 there, as it is where a type is declared: `Variant "Fail" carries 0 payload(s) but got 1`. Where the unions give the tag different counts, the message lists each (`carries 0 or 1 payload(s)`). A primitive's name written alone, such as `Text`, is not reported, since it names the primitive as much as `HttpBody`'s tag.

A `latest-per-key` key such a variant builds is now typed, so one holding a `Float` is E0233, as a key of a union with one declaring union already was.
