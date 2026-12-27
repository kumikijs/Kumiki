---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
---

An app built by `kumiki build` is smaller: a tile carries its `$el` payload only where a reducer can read it, a reducer takes off its payload and its pending writes only what its body names, and the runtime code behind `tile.mount` / `tile.unmount` and `route.enter` / `route.leave` / `route.error` ships only to an app with a reducer on one — a counter's `--bundle` output drops from 14.6 KB to 13.9 KB gzipped.

`CoreParts` gains `trackTileEvents` and `routeEvents`, in the new runtime modules `tile-events` and `route-events`. The package's `mount` and `mountCore` bring both; a host that assembles a mount from the runtime's modules hands them over for those reducers to run.
