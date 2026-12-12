---
"@kumikijs/compiler": patch
"@kumikijs/cli": patch
---

A member a union's tags do not give it, such as `.filter`, `.length`, or `.get-or` on `type Outcome = Ok(Int) | Fail`, is E0108: a union has `show`, the `is-` member of each `Option` or `Result` tag it names, and their other members only when every variant is one of their tags.

The runtime reads a member off the variant object a union value holds. Every name the runtime had a member for passed `check` on a union, so another receiver's member read the variant object as that receiver's value, and a member of `Option` or `Result` read a variant that is none of its tags as if it were the payload:

```kumiki
type Foo(T) = A(T) | B
type Outcome = Ok(Int) | Fail

fn f(x: Foo(Int)) -> Int = x.filter(1)
fn g(o: Outcome) -> Int = o.get-or(0) + 1
```

```
before: (no diagnostic); f(A(1)) handed back {"_tag": "A", "_0": 1} as an Int, and g(Fail) "[object Object]1"
after:  error E0108 undef-member: Type "Foo(Int)" has no member ".filter" — a union has no fields; read a variant's payload with a match — it is a member of Map / Set / List / Option
        error E0108 undef-member: Type "Outcome" has no member ".get-or" — a union has no fields; read a variant's payload with a match — it is a member of Map / Option / Result
```

A union's members are now:

- `show`, which reads any value.
- `is-some`, `is-none`, `is-ok` and `is-err`, each where the union names its tag, typed `Bool`: `.is-ok` on `type Health = Ok | Degraded | Down` tests for `Ok`, and `.is-err` on it is E0108.
- The other members of `Option` where every variant is `Some` with one payload or `None` with none, and those of `Result` where every variant is `Ok` or `Err` with one payload each. They read the union as that `Option` or `Result`, and their results are typed as on it: on `type Pick = Some(Int) | None`, `.get-or(0)` is an `Int`.

Any other name is E0108, read or written. So `u.length := 1` on `type U = A(Int) | Z` is E0108, and so is `o.get := 9` on `type O = Some(Int) | Other(Int)`, which replaced the whole of an `Other(5)` with `9`. A write through one of a union's members is E0602, except through `.get`, which is a step on a union that has it, as on an `Option` or a `Result`. A member that takes an argument and is written without one, such as `text(p.get-or.show)`, is E0213 on a union, as on a `Result`.
