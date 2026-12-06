---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

An entry in a reducer-test's `expect.effects` written as a call now takes the arguments an `emit` of its effect takes, and a failure on its arguments prints both argument lists.

`ping(())` or `ping(1, 2)` on an effect declared `in=Unit` passed `check`, and the test could never pass, because the reducer emits `ping` with no argument. Such an entry is now E0213, as `emit ping(())` in a reducer is. A bare entry (`ping`) still matches the effect whatever its arguments.

```
before: (no diagnostic)
after:  error E0213 call-arity-mismatch: Effect "ping" expects 0 argument(s) but got 1
```

A test that fails on an entry's arguments printed the effect's name on both sides and the path alone, so it did not say what differed. The `diff at:` line now ends with both argument lists:

```
before: diff at:  effects[0].args
after:  diff at:  effects[0].args  [1] -> [2]
```

A wildcard on the expected side of a `diff at:` arrow, for a slot as for an effect's arguments, now shows what it stands for, `<slots.X>` as the slot's final value and `<any-id>` as `"<any-id>"`, where the slot arrow printed an internal marker:

```
before: diff at:  slots.xs  [{"@@kumiki:wild":"any-id"}] -> ["a","b"]
after:  diff at:  slots.xs  ["<any-id>"] -> ["a","b"]
```
