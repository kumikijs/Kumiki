---
"@kumikijs/compiler": patch
---

A variant of a union the program declares, and an Int or Float's `abs`, `neg`, `min`, `max` and `clamp`, now have a type, so E0233 judges a `latest-per-key` key written with them and the other checks read them as they read any typed value

```
type Spot = {lat: Float, lng: Float}
type Pt = Pt(Float) | Origin
effect load cap=http.get in=Spot out=Result(Text, HttpError)
            policy=latest-per-key(Pt($1.lat))
```

Before, the checker gave `Pt($1.lat)` no type, and `$1.lat.abs` none either, so a key built from either passed check unjudged, although `Pt($1.lat)` holds a `Float` (inside which NaN, Infinity and -Infinity are one key) and `$1.lat.abs` is one (whose NaN is one key though `NaN == NaN` is false). After, `Pt($1.lat)` is a `Pt` and `$1.lat.abs` a `Float`, and both keys are E0233 at the key.

A tag only one union declares, and that one the program's own, is a value of that union. A generic union is applied to what the payloads make its parameters: `Tag(1.5)` of `type Tagged(A) = Tag(A) | Untagged` is a `Tagged(Float)`, and `Untagged` a `Tagged(?)`. A tag two or more unions declare, a standard-library union such as `HttpBody` or `FormValue` among them, or one written with a different number of payloads than its union declares, still has no type of its own; a declared type decides it, as it does `Some` and `None`.

The same types reach the other checks. With `type Mode = Light | Dark`, `let m = Light in match m with | Light -> 1` is now E0227 for the missing `Dark` arm. With `type Size = Small | Large(Int)`, `Small < Large(1)` is now E0201 `Operator "<" cannot compare Size with Size`, and `if Origin then 1 else 2` is E0201 `Condition of "if" must be Bool but got Pt`.

Values that are one of several readings, the branches of an `if` or a `match` and the items of a List or Map literal, take the decided type whichever is written first, `Some`, `None`, `Ok` and `Err` included: `if b then None else Some(1.5)` is an `Option(Float)`, as `if b then Some(1.5) else None` already was, where before it was an `Option(?)`.

`abs` and `neg` keep the receiver's type, so a `nominal` keeps its name as it does under unary `-`: with `type Cents = nominal Int` and `type Yen = nominal Int`, writing `c.neg` to a `Yen` slot is E0201. A receiver with a `where` answers its bare `Int` or `Float`, since `neg` breaks `positive`. `min`, `max` and `clamp` answer a `Float` when the receiver or any argument is a `Float`, and an `Int` when all are `Int`s, so `n.max(1)` is an `Int` and `n.max(0.5)` a `Float`. An Int's `min`, `max` or `clamp` given no `Float` and an argument whose type is undecided stays undecided, and `pow`, which the spec gives no result type, stays without one.

The new types reach code generation too: a Map literal keyed by such an expression reads its keys back as the numbers or variants they are, where before they read back as text.
