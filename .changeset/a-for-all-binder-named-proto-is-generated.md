---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A property-test generates a `for-all` binder, record field, Map key or Set member spelled `__proto__` as an own entry, and a tile prop named `__proto__` is an ordinary prop rather than the props' prototype.

The generator and the compiled `for-all` built each of these by assigning to `"__proto__"`, which in JavaScript goes to the inherited prototype setter and makes no key: a binder or field read `Object.prototype` in its place, and a Map or Set lost the entry, an object a Map held there becoming its prototype instead. So an invariant that needed the generated value failed whatever the program did, one that held without it passed without testing it, and a counterexample left it out. A property-test that binds `__proto__` itself to a generated Int and checks a reducer adds one to it failed on the first case with nothing bound:

```
$ kumiki test proto-as-a-name.kumiki
FAIL  bump-from-a-binder (1 cases, 0ms)
  expected: invariant holds for all generated inputs
  actual:   counterexample (case 1/100): {}
  diff at:  (property)
```

Each is now an own entry of the generated value, so the trial reads the generated value, shrinking keeps it, and a counterexample reports it. The same test now runs every case:

```
$ kumiki test proto-as-a-name.kumiki
PASS  bump-from-a-binder (100 cases, 30ms)
```

A tile prop named `__proto__`, in a props block or as a named argument, was likewise written as a plain `__proto__:` key, which sets the props object's prototype. A record written there handed the tile its fields as props: `text("k") {__proto__: {pad: "lg", id: "a"}}` rendered padded and with `id="a"`, though no `pad` or `id` prop was written. It is now a prop of that name, which no tile reads, so the tile renders as it does with any other prop it does not read.
