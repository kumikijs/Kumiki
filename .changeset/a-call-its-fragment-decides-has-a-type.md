---
"@kumikijs/compiler": minor
---

`map`, `map-err`, `flat-map`, `fold` and `zip` now have a result type, so writing one to a place of another type is E0201 and the members chained after it are checked.

They answered no type, and a value of no type lands anywhere:

```kumiki
slot ys : List(Int) = []
ys := xs.map($1.show)              # before: ok, and the slot held ["1","2"]
                                   # after:  E0201 Expected Int but got Text
ys := xs.map($1 * 2).push("w")     # before: ok
                                   # after:  E0201 Expected Int but got Text
```

The type is built from the receiver's and the fragment's: `List(T).map(f)` is a `List` of `f`'s result, `fold` its accumulator, `xs.zip(ys)` a `List(Tuple(T, U))`, `Map(K, V).map(f)` a `Map(K, R)`, and `Option`, `Result` and a union that reads as one alike. A `match` on such a result is held to its arms (E0227), and a member it lacks is E0108.

What a program reads through such a result is now correct too: `nums.fold(picked, $1.add($2)).to-list` from a `Set(Int)` answers Ints, where it answered their key strings, and a Set literal a `map` fragment writes into a `Set` field is built as a Set.

A `fold` from `{}` still has no type, since `{}` is the empty Map and the empty Set alike, and nor has one whose fragment's result the checker cannot decide.

The argument of `zip` is held to a `List`, so `xs.zip(5)` is E0201. A record or a list that holds one of several variants, as `if b then {at: Some(1)} else {at: None}` does, now lands only where the declared union has each of them.
