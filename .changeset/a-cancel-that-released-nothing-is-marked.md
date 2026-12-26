---
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

An `http.cancel` that released nothing is marked `"released": false` on its `effect-cancel` step in the episode log.

Every cancel wrote the same step whether or not anything answered to its id, so a wrong id and a cancel that came too late read as a cancel that worked. A cancel that released something (a request in flight, a `queue` entry still waiting, or a pending `debounce` timer) records the step unmarked. A cancel of an empty id, `EffectId.none`, records a marked step where it recorded none. A reader that counts `effect-cancel` steps as releases has to skip the marked ones. The dev panel shows them as `(released nothing)`.
