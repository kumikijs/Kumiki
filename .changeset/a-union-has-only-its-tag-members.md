---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

A member of another receiver on a union, such as `.filter`, `.keys` or `.length`, is E0108: a union has `show`, and the members of `Option` or `Result` only when it names their variants.

The runtime reads a member off the variant object a union value holds. Every name the runtime had a member for passed `check` on a union, so another receiver's member read the variant object as that receiver's value:

```kumiki
type Foo(T) = A(T) | B

fn f(x: Foo(Int)) -> Int = x.filter(1)
```

```
before: (no diagnostic); f(A(1)) handed back {"_tag": "A", "_0": 1} as an Int, and x.keys ["_tag", "_0"]
after:  error E0108 undef-member: Type "Foo(Int)" has no member ".filter" — a union has no fields; read a variant's payload with a match — it is a member of Map / Set / List / Option
```

A union's members are now `show`, the `Option` members when it names `Some` or `None`, and the `Result` members when it names `Ok` or `Err`, which read that variant by its tag: `.is-ok` on `type Health = Ok | Degraded | Down` still checks. Any other name is E0108, read or written, so `u.length := 1` on `type U = A(Int) | Z` is E0108 rather than E0602, and so is `.get` on a union that names none of those variants. A write through one of a union's members stays E0602.
