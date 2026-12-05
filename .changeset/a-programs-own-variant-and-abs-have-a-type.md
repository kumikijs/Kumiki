---
"@kumikijs/compiler": patch
---

A variant of a union the program declares, and an Int or Float's `abs`, `neg`, `min`, `max` and `clamp`, now have a type, so E0233 judges a `latest-per-key` key written with them

```
type Spot = {lat: Float, lng: Float}
type Pt = Pt(Float) | Origin
effect load cap=http.get in=Spot out=Result(Text, HttpError)
            policy=latest-per-key(Pt($1.lat))
```

Before, the checker gave `Pt($1.lat)` no type, and `$1.lat.abs` none either, so a key built from either passed check unjudged although it holds a `Float`, whose NaN, Infinity and -Infinity are one key. After, `Pt($1.lat)` is a `Pt` and `$1.lat.abs` a `Float`, and both keys are E0233 at the key.

A tag only one of the program's unions declares is a value of that union. A generic union is applied to what the payloads make its parameters: `Tag(1.5)` of `type Tagged(A) = Tag(A) | Untagged` is a `Tagged(Float)`, and `Untagged` a `Tagged(?)`. A tag two unions declare, or one written with a different number of payloads than its union declares, still has no type of its own; a declared type decides it, as it does `Some` and `None`.

`abs` and `neg` keep the receiver's type. `min`, `max` and `clamp` answer a `Float` when the receiver or any argument is a `Float`, and an `Int` when all are `Int`s, so `n.max(1)` is an `Int` and `n.max(0.5)` a `Float`. An Int's `min`, `max` or `clamp` given an argument whose type is undecided stays undecided, and `pow`, which the spec gives no result type, stays without one.

The new types reach code generation too: a Map literal keyed by such an expression reads its keys back as the numbers or variants they are, where before they read back as text.
