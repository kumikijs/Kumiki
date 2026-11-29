---
"@kumikijs/compiler": patch
---

A `between` bound or `one-of` value over an `Int` written with a point, such as `Int where between(0, 0.5)`, is now E0201 at the literal instead of building a check against `0.5`

A bound over an `Int` was held only to the safe range, so one written with a
point was not reported, and the build tested the number it was read as
(`v >= 0 && v <= 0.5` for the first of these):

```kumiki
type Small = Int where between(0, 0.5)
type Size  = Int where one-of(1, 2.5)
type Huge  = Int where between(0, 9007199254740993.5)
```

Each is now reported at the literal, named as written:

```
error E0201 type-mismatch at 1:35: Expected Int but got Float: argument 2 of refinement "between" is 0.5, written with a point, but it is written over Int
error E0201 type-mismatch at 2:34: Expected Int but got Float: argument 2 of refinement "one-of" is 2.5, written with a point, but it is written over Int
error E0201 type-mismatch at 3:35: Expected Int but got Float: argument 2 of refinement "between" is 9007199254740993.5, written with a point, but it is written over Int
```

A base that becomes `Int` where a generic is applied is judged the same way,
once however often the generic is applied, and a `property-test` whose
`for-all` type reaches the application before it is checked no longer
swallows that report, nor the E0217 for a bound past the safe range. Over a
`Float` or `Time` base a bound may still be written with a point.
