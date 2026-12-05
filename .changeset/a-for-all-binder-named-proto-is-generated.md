---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

A property-test generates a `for-all` binder, record field, Map key or Set member named `__proto__` like any other, and a tile prop named `__proto__` is a prop like any other rather than the prototype of the tile's props.

The generator and the compiled `for-all` built each of these by assigning to `"__proto__"`, which in JavaScript goes to the inherited prototype setter and makes no key. The trial read `Object.prototype` in its place, so an invariant that needed the generated value failed whatever the program did, one that also held for `Object.prototype` passed without testing it, and a counterexample left it out:

```
before: FAIL  bump-from-a-record (1 cases)
          actual:   counterexample (case 1/100): {"x":{"n":0}}
after:  PASS  bump-from-a-record (100 cases)
```

Each is now an own entry of the generated value, so the trial reads the generated value, shrinking keeps it, and a counterexample reports it.

A tile prop named `__proto__`, in a props block or as a named argument, was likewise written as a plain `__proto__:` key, which sets the props object's prototype. A record written there handed the tile its fields as props: `text("k") {__proto__: {pad: "lg", id: "a"}}` rendered padded and with `id="a"`, though no `pad` or `id` prop was written. It is now a prop of that name, which no tile reads, so the tile renders as it does with any other prop it does not read.
