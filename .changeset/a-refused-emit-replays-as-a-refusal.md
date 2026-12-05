---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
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

Replay now refuses each emit as if it were the effect's only one, and records around it the steps the live dispatcher writes for that one emit. An emit naming no effect, and a refused capability under every policy but `debounce` and `queue`, is the panic alone. Those two claim the `effect-start` at the emit, so there the panic comes right after that start, followed by the `effect-cancel` that releases it, which replay reports as a new `effect-cancel` event and `kumiki replay` prints as `[effect-cancel] <name>`. Replay keeps no policy state across emits, so under `once`, `throttle` and `debounce` it reports a panic for each refused emit where the run reported one only for the emit that launched, and under `queue` and `debounce` the panic sits right after its own `effect-start` rather than after the reducer's later emits. A standard effect is refused only for want of the capability `mount` installs it under, and an `http.cancel` effect's capability is not checked, as the live dispatcher does not check it.

`ReplayApp`, the app `replayEpisodes` takes, gains `caps`, the capabilities `app.caps` declares, and its `effects` carry each effect's `cap` and `policy`, so a host calling `replayEpisodes` passes them as a compiled app has them. The server pass no longer refuses an `http.cancel` effect whose capability `app.caps` leaves out, as the live dispatcher does not.
