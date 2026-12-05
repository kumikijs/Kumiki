---
"@kumikijs/runtime": patch
---

`tile.mount` and `tile.unmount` reducers that keep re-rendering each other are stopped after 20 renders in a row and reported, instead of overflowing the stack.

A tile whose `tile.mount` reducer hides it and whose `tile.unmount` reducer shows it again never settles: each reducer renders at once, and that render fires the next event inside it. `mount` threw `Maximum call stack size exceeded`, which named neither the tile nor the reducers, and left nothing of the app running:

```
before: [mount] Maximum call stack size exceeded
after:  [kumiki] tile.mount and tile.unmount reducers started more than 20 renders in a row: tile.mount(Flicker) -> tile.unmount(Flicker) -> … -> tile.mount(Flicker) — stopped, tile.mount(Flicker) not run
```

The limit is the one a redirect chain has (docs/spec/routing.md). The 20th render runs none of the `tile.mount` and `tile.unmount` reducers it owes and reports each on `console.error`. The app stays mounted with that render, and the tiles it shows count as mounted. It is not a panic: `app.error` does not fire and no `panic` step is recorded. A chain that settles within 20 renders runs as before (docs/spec/lifecycle.md).
