---
"@kumikijs/compiler": patch
"@kumikijs/runtime": patch
---

The `KumikiProviders` type the Vite plugin writes with `types: true` answers with the plain value the runtime takes, and `mount`, `hydrate` and `defineKumikiElement` take a value of it without a cast.

For `out=Result(T, E)` a provider answers `{kind: "ok", value: T}` or `{kind: "err", value: E}`, where the types asked for the tagged value a program matches on, and it is typed with the request a `map-request` builds and with the `signal`. Several effects on one capability no longer make the file fail to compile. A provider written by hand may name the type of its input, `(input: {amount: number}) => …`.
