---
"@kumikijs/runtime": patch
"@kumikijs/cli": patch
---

`kumiki replay` and `episode-test` refuse an emit the live dispatcher refuses (one naming no effect, or one whose capability `app.caps` does not declare) and report the panic the run recorded, rather than an `effect-start` the run never had.

Replay answered every emit from its mock, or marked it ignored, without looking it up. An episode that panicked live on a refused emit therefore replayed clean:

```
before: [reducer] submit
        [effect-start] save(["draft"])
        [effect-end] save (ignored)
after:  [reducer] submit
        [panic:capability] capability "storage.write" is not declared in app.caps  effect "save"
```

Replay now records the steps the live dispatcher writes for the refusal and no others. An emit naming no effect, and a refused capability under every policy but `debounce` and `queue`, is the panic alone. Those two claim the `effect-start` at the emit, so there the panic comes between that start and the `effect-cancel` that releases it, which replay reports as a new `effect-cancel` event and `kumiki replay` prints as `[effect-cancel] <name>`. A standard effect is not refused for want of an entry, since a mount installs it and replay mounts nothing, and an `http.cancel` effect's capability is not checked, as it is not live.

`ReplayApp`, the app `replayEpisodes` takes, gains `caps`, the capabilities `app.caps` declares, and its `effects` carry each effect's `cap` and `policy`, so a host calling `replayEpisodes` passes them as a compiled app has them.
